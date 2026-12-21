import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import type { PoolClient } from 'pg'
import { appPool } from './db.js'
import { HttpError } from './validate.js'

// --- Session (JWT in an httpOnly cookie) ------------------------------------

export const SESSION_COOKIE = 'gospace_session'
const SESSION_HOURS = 8

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET
  if (!secret || secret.length < 32) throw new HttpError(500, 'JWT_SECRET is not configured (server/.env, at least 32 characters)')
  return secret
}

// Sessions end when the password changes (reset or change-password): every
// JWT carries the user's users.updated_at at the time it was issued (claim
// "pwc", the exact timestamp as text), and requireAuth rejects a token whose
// pwc no longer matches the database. In this app users.updated_at is only
// written when the password changes (profile edits write
// user_profiles.updated_at; sign-in writes last_login_at) — anything that
// starts writing users.updated_at for another reason will also end sessions.
// An exact match on the stored value avoids the sub-second race of comparing
// it with the JWT's whole-second "iat".
const PASSWORD_CHANGED_SQL = `to_char(updated_at, 'YYYY-MM-DD"T"HH24:MI:SS.US')`

/** users.updated_at as the session's "password changed at" stamp (null if the user doesn't exist). */
export async function passwordChangedStamp(db: PoolClient | typeof appPool, userId: number): Promise<string | null> {
  const { rows } = await db.query<{ pwc: string }>(`select ${PASSWORD_CHANGED_SQL} as pwc from app.users where user_id = $1`, [userId])
  return rows[0]?.pwc ?? null
}

/** Signs the session for the user's current password (pwc = their users.updated_at). */
export async function startSession(res: Response, userId: number, db: PoolClient | typeof appPool = appPool): Promise<void> {
  const pwc = await passwordChangedStamp(db, userId)
  if (pwc === null) throw new HttpError(401, 'Not signed in', 'UNAUTHENTICATED')
  setSessionCookie(res, userId, pwc)
}

function setSessionCookie(res: Response, userId: number, pwc: string): void {
  const token = jwt.sign({ sub: String(userId), pwc }, jwtSecret(), { algorithm: 'HS256', expiresIn: `${SESSION_HOURS}h` })
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_HOURS * 60 * 60 * 1000,
    path: '/',
  })
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' })
}

/** The session cookie's claims if its signature and expiry are valid (not yet checked against the database). */
function sessionClaims(req: Request): { userId: number; pwc: string } | null {
  const token: unknown = req.cookies?.[SESSION_COOKIE]
  if (typeof token !== 'string' || !token) return null
  try {
    const payload = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'] })
    if (typeof payload !== 'object') return null
    const id = Number(payload.sub)
    const pwc = typeof payload.pwc === 'string' ? payload.pwc : null
    return Number.isInteger(id) && id > 0 && pwc ? { userId: id, pwc } : null
  } catch {
    return null
  }
}

/**
 * The signed-in user's id, or null: no cookie, expired or tampered, the user
 * no longer exists, or the password changed after the session was issued.
 */
export async function sessionUserId(req: Request): Promise<number | null> {
  const claims = sessionClaims(req)
  if (!claims) return null
  const current = await passwordChangedStamp(appPool, claims.userId)
  return current !== null && current === claims.pwc ? claims.userId : null
}

export type AuthedRequest = Request & { userId: number }

/** 401 unless a valid session cookie is present; sets req.userId (checked once per request). */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  if ((req as Partial<AuthedRequest>).userId) return next()
  const userId = await sessionUserId(req)
  if (userId === null) throw new HttpError(401, 'Not signed in', 'UNAUTHENTICATED')
  ;(req as AuthedRequest).userId = userId
  next()
}

/**
 * The only API routes that answer without a session ("METHOD /path" under
 * /api): signing in and out, the session check the app starts with,
 * registering (the register page is public, with its two lookups), the
 * password reset flow, and the health check. Everything else, including any
 * route added later, needs a session (requireApiSession).
 */
export const PUBLIC_API_ROUTES: ReadonlySet<string> = new Set([
  'GET /health',
  'GET /auth/me',
  'POST /auth/login',
  'POST /auth/logout',
  'POST /auth/register',
  'GET /departments',
  'GET /positions',
  'POST /auth/forgot-password',
  'POST /auth/reset-password',
])

export function isPublicApiRoute(method: string, path: string): boolean {
  const m = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase()
  return PUBLIC_API_ROUTES.has(`${m} ${path.replace(/\/+$/, '') || '/'}`)
}

/** Mounted on /api before every router: default-deny, so a new route is locked unless it is added to PUBLIC_API_ROUTES. */
export async function requireApiSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (isPublicApiRoute(req.method, req.path)) return next()
  return requireAuth(req, res, next)
}

// --- Validation (mirrors the client: src/i18n/nameValidation.ts, the password forms)

export const NAME_FIELDS = ['first_name_th', 'last_name_th', 'first_name_en', 'last_name_en'] as const
export type NameField = (typeof NAME_FIELDS)[number]
const NAME_MAX = 100
const THAI_NAME = /^[ก-ฺเ-๎ -]+$/
const HAS_THAI_CONSONANT = /[ก-ฮ]/
const ENGLISH_NAME = /^[A-Za-z '’-]+$/
const HAS_LATIN_LETTER = /[A-Za-z]/

/** Trimmed names, or a 400 with a code per invalid field (required / tooLong / invalidThai / invalidEnglish). */
export function validateNames(body: Record<string, unknown>): Record<NameField, string> {
  const fields: Record<string, string> = {}
  const out = {} as Record<NameField, string>
  for (const field of NAME_FIELDS) {
    const raw = body[field]
    const value = typeof raw === 'string' ? raw.trim() : ''
    if (!value) fields[field] = 'required'
    else if (Array.from(value).length > NAME_MAX) fields[field] = 'tooLong'
    else if (field.endsWith('_th') ? !(THAI_NAME.test(value) && HAS_THAI_CONSONANT.test(value)) : !(ENGLISH_NAME.test(value) && HAS_LATIN_LETTER.test(value)))
      fields[field] = field.endsWith('_th') ? 'invalidThai' : 'invalidEnglish'
    out[field] = value
  }
  if (Object.keys(fields).length) throw new HttpError(400, 'Invalid name fields', 'VALIDATION', fields)
  return out
}

/** Same rule as the account forms: at least 10 characters, a number, and a symbol. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 10 || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) return 'newTooWeak'
  if (password.length > 128) return 'newTooWeak'
  return null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Trimmed, lowercased email (stored lowercased; unique on LOWER(email)). */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  return email.length <= 255 && EMAIL.test(email) ? email : null
}

export function parseId(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d{1,9}$/.test(raw) ? Number(raw) : NaN
  return Number.isInteger(n) && n > 0 ? n : null
}

// --- Activity log (app.user_activity_logs) -----------------------------------

export type ActivityAction =
  | 'register'
  | 'login'
  | 'login_failed'
  | 'logout'
  | 'profile_update'
  | 'password_change'
  | 'password_reset_requested'
  | 'password_reset_completed'
  | 'report_pdf'

/**
 * user_id when the user is known; attempted_email only when the email matches
 * no account — a failed sign-in (data dictionary) or a password reset request
 * for an unknown email. The table's CHECK requires one of the two.
 */
export async function logActivity(
  db: PoolClient | typeof appPool,
  entry: { userId: number | null; attemptedEmail?: string | null; action: ActivityAction },
): Promise<void> {
  await db.query('insert into app.user_activity_logs (user_id, attempted_email, action) values ($1, $2, $3)', [
    entry.userId,
    entry.userId === null ? (entry.attemptedEmail ?? null) : null,
    entry.action,
  ])
}

// --- User shape returned to the client --------------------------------------

export type ApiUser = {
  user_id: number
  email: string
  first_name_th: string
  last_name_th: string
  first_name_en: string
  last_name_en: string
  department_id: number
  position_id: number
}

export const USER_SELECT = `
  select u.user_id, u.email, p.first_name_th, p.last_name_th, p.first_name_en, p.last_name_en, p.department_id, p.position_id
    from app.users u
    join app.user_profiles p on p.user_id = u.user_id`

export async function loadUser(userId: number): Promise<ApiUser | null> {
  const { rows } = await appPool.query<ApiUser>(`${USER_SELECT} where u.user_id = $1`, [userId])
  return rows[0] ?? null
}
