import bcrypt from 'bcryptjs'
import { createHash, randomBytes } from 'node:crypto'
import { Router, type Request } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { clearSessionCookie, logActivity, normalizeEmail, passwordProblem } from '../auth.js'
import { appPool } from '../db.js'
import { appBaseUrl, passwordResetMail, sendMail, type MailLanguage } from '../mailer.js'
import { HttpError } from '../validate.js'

// Password reset by emailed link (FR-03), on app.password_reset_tokens
// (data dictionary T05). Only the SHA-256 hash of a token is stored; the
// token itself exists only in the emailed link.

const BCRYPT_COST = 12
const TOKEN_BYTES = 32
export const RESET_TOKEN_MINUTES = 30
/** Every forgot-password response takes at least this long, whether or not the account exists. */
const FORGOT_MIN_RESPONSE_MS = 700
const WINDOW_MS = 15 * 60 * 1000

/** 43 base64url characters = 32 random bytes. */
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/

export function hashResetToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

function rateLimited(message: string) {
  return (_req: Request, res: import('express').Response) => {
    res.status(429).json({ error: message, code: 'RATE_LIMITED' })
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export type PasswordResetLimits = { perIp: number; perEmail: number; resetPerIp: number }

const DEFAULT_LIMITS: PasswordResetLimits = { perIp: 10, perEmail: 3, resetPerIp: 20 }

/**
 * POST /api/auth/forgot-password and POST /api/auth/reset-password. A factory,
 * so every app instance (each test) gets its own rate-limit counters.
 */
export function createPasswordResetRouter(limits: PasswordResetLimits = DEFAULT_LIMITS): Router {
  const router = Router()

  // Requests per IP, and per email address (whatever the IP), per 15 minutes.
  // Counted whether or not the account exists, so a 429 reveals nothing either.
  const forgotPerIp = rateLimit({
    windowMs: WINDOW_MS,
    limit: limits.perIp,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: rateLimited('Too many reset requests. Try again later.'),
  })
  const forgotPerEmail = rateLimit({
    windowMs: WINDOW_MS,
    limit: limits.perEmail,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: (req) => `email:${normalizeEmail((req.body as Record<string, unknown> | undefined)?.email) ?? `ip:${ipKeyGenerator(req.ip ?? '')}`}`,
    handler: rateLimited('Too many reset requests. Try again later.'),
  })
  const resetPerIp = rateLimit({
    windowMs: WINDOW_MS,
    limit: limits.resetPerIp,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: rateLimited('Too many attempts. Try again later.'),
  })

  /**
   * POST /api/auth/forgot-password {email, language} — always the same 200
   * response after the same minimum time, whether or not the email has an
   * account. For an account: a new token (older unused ones are expired), a
   * log row, and the emailed link (sent in the background, so SMTP time never
   * shows in the response time).
   */
  router.post('/auth/forgot-password', forgotPerIp, forgotPerEmail, async (req, res) => {
    const started = Date.now()
    const body = (req.body ?? {}) as Record<string, unknown>
    const email = normalizeEmail(body.email)
    if (!email) throw new HttpError(400, 'Enter a valid email address', 'VALIDATION', { email: 'invalidEmail' })
    // The email's language: the one selected in the app, or both (EN + TH) when the request does not say.
    const language: MailLanguage | null = body.language === 'th' || body.language === 'en' ? body.language : null

    const { rows } = await appPool.query<{ user_id: number; email: string }>('select user_id, email from app.users where lower(email) = $1', [email])
    const user = rows[0]
    if (user) {
      const token = randomBytes(TOKEN_BYTES).toString('base64url')
      const client = await appPool.connect()
      let expires: { date: string; time: string }
      try {
        await client.query('begin')
        // Older unused links of this user stop working (expired now; used_at stays empty = never used).
        await client.query(
          'update app.password_reset_tokens set expires_at = least(expires_at, localtimestamp) where user_id = $1 and used_at is null',
          [user.user_id],
        )
        const inserted = await client.query<{ date: string; time: string }>(
          `insert into app.password_reset_tokens (user_id, token_hash, expires_at)
           values ($1, $2, localtimestamp + make_interval(mins => $3))
           returning to_char(expires_at, 'YYYY-MM-DD') as date, to_char(expires_at, 'HH24:MI') as time`,
          [user.user_id, hashResetToken(token), RESET_TOKEN_MINUTES],
        )
        expires = inserted.rows[0]
        await logActivity(client, { userId: user.user_id, action: 'password_reset_requested' })
        await client.query('commit')
      } catch (error) {
        await client.query('rollback')
        throw error
      } finally {
        client.release()
      }
      const link = `${appBaseUrl()}/reset-password?token=${token}`
      void sendMail(passwordResetMail(user.email, link, expires, RESET_TOKEN_MINUTES, language)).catch((error: unknown) => {
        console.error('[mail] password reset email failed:', error)
      })
    } else {
      await logActivity(appPool, { userId: null, attemptedEmail: email, action: 'password_reset_requested' })
    }

    await sleep(Math.max(0, FORGOT_MIN_RESPONSE_MS - (Date.now() - started)))
    res.json({ ok: true })
  })

  /**
   * POST /api/auth/reset-password {token, new_password} — the token must
   * exist, be unused and not expired; any other case is the same generic
   * INVALID_RESET_TOKEN. Sets the password (bcrypt 12), marks the token used,
   * expires the user's other unused tokens, and logs it. Changing the
   * password ends every existing session (see startSession in auth.ts);
   * the client then signs in again.
   */
  router.post('/auth/reset-password', resetPerIp, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const token = typeof body.token === 'string' ? body.token : ''
    const problem = passwordProblem(body.new_password)
    if (problem) throw new HttpError(400, 'Weak password', 'VALIDATION', { new_password: problem })
    const invalid = () => new HttpError(400, 'This link is invalid or has expired', 'INVALID_RESET_TOKEN')
    if (!TOKEN_FORMAT.test(token)) throw invalid()

    const hash = await bcrypt.hash(body.new_password as string, BCRYPT_COST)
    const client = await appPool.connect()
    try {
      await client.query('begin')
      const found = await client.query<{ token_id: number; user_id: number }>(
        `select token_id, user_id from app.password_reset_tokens
          where token_hash = $1 and used_at is null and expires_at > localtimestamp
          for update`,
        [hashResetToken(token)],
      )
      const row = found.rows[0]
      if (!row) {
        await client.query('rollback')
        throw invalid()
      }
      await client.query('update app.users set password_hash = $2, updated_at = now() where user_id = $1', [row.user_id, hash])
      await client.query('update app.password_reset_tokens set used_at = localtimestamp where token_id = $1', [row.token_id])
      await client.query(
        'update app.password_reset_tokens set expires_at = least(expires_at, localtimestamp) where user_id = $1 and used_at is null',
        [row.user_id],
      )
      await logActivity(client, { userId: row.user_id, action: 'password_reset_completed' })
      await client.query('commit')
    } catch (error) {
      if (!(error instanceof HttpError)) await client.query('rollback').catch(() => {})
      throw error
    } finally {
      client.release()
    }
    clearSessionCookie(res)
    res.json({ ok: true })
  })

  return router
}
