import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { appPool } from '../src/db.js'
import { setMailDeliveryForTests } from '../src/mailer.js'
import { hashResetToken } from '../src/routes/passwordReset.js'
import { captureMail, cleanupTestUsers, login, NEW_PASSWORD, registerUser, STRONG_PASSWORD, testEmail, tokenFromMail, waitForMail } from './helpers.js'

const app = createApp()
const outbox = captureMail()

beforeAll(async () => {
  await cleanupTestUsers()
})

afterAll(async () => {
  await cleanupTestUsers()
  setMailDeliveryForTests(null)
})

async function forgot(email: string, language: 'en' | 'th' = 'en') {
  const started = Date.now()
  const res = await request(app).post('/api/auth/forgot-password').send({ email, language })
  return { res, ms: Date.now() - started }
}

async function logActions(userId: number | null, attemptedEmail?: string): Promise<string[]> {
  const { rows } = userId === null
    ? await appPool.query<{ action: string; user_id: number | null }>('select action, user_id from app.user_activity_logs where attempted_email = $1 order by log_id', [attemptedEmail])
    : await appPool.query<{ action: string; user_id: number | null }>('select action, user_id from app.user_activity_logs where user_id = $1 order by log_id', [userId])
  return rows.map((r) => r.action)
}

describe('POST /api/auth/forgot-password', () => {
  it('gives an unknown email the same response, at the same minimum time, as a known one', async () => {
    const known = testEmail('known')
    await registerUser(app, known)
    const before = outbox.length
    const a = await forgot(known)
    const b = await forgot(testEmail('nobody'))
    expect(a.res.status).toBe(200)
    expect(b.res.status).toBe(200)
    expect(b.res.body).toEqual(a.res.body)
    expect(a.ms).toBeGreaterThanOrEqual(690)
    expect(b.ms).toBeGreaterThanOrEqual(690)
    expect(Math.abs(a.ms - b.ms)).toBeLessThan(250)
    await waitForMail(outbox, before + 1)
    expect(outbox.length).toBe(before + 1) // only the known address got an email
  })

  it('stores only a SHA-256 hash with a 30-minute expiry, and emails the link in the chosen language', async () => {
    const email = testEmail('hash')
    const userId = await registerUser(app, email)
    const before = outbox.length
    await forgot(email, 'th')
    const mail = await waitForMail(outbox, before + 1)
    const token = tokenFromMail(mail)
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/) // 32 random bytes
    expect(mail.to).toBe(email)
    expect(mail.subject).toContain('ตั้งรหัสผ่านใหม่')
    expect(mail.text).toContain('http://app.test/reset-password?token=')
    expect(mail.text).toContain('30 นาที')
    const { rows } = await appPool.query<{ token_hash: string; minutes: number; used_at: string | null }>(
      'select token_hash, round(extract(epoch from expires_at - created_at) / 60)::int as minutes, used_at from app.password_reset_tokens where user_id = $1',
      [userId],
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].token_hash).toBe(hashResetToken(token))
    expect(rows[0].token_hash).not.toContain(token)
    expect(rows[0].minutes).toBe(30)
    expect(rows[0].used_at).toBeNull()
  })

  it("builds the link from APP_BASE_URL, never from the request's Host header", async () => {
    const own = createApp() // its own rate-limit counters, so the other tests keep their budget
    const email = testEmail('host')
    await registerUser(own, email)
    const before = outbox.length
    await request(own).post('/api/auth/forgot-password').set('Host', 'evil.example').set('X-Forwarded-Host', 'evil.example').send({ email, language: 'en' })
    const mail = await waitForMail(outbox, before + 1)
    expect(mail.text).toContain('http://app.test/reset-password?token=')
    expect(`${mail.text} ${mail.html}`).not.toContain('evil.example')
    expect(mail.html).toContain('href="http://app.test/reset-password?token=')
  })

  it('writes the email in both languages when the request does not say which', async () => {
    const own = createApp()
    const email = testEmail('bilingual')
    await registerUser(own, email)
    const before = outbox.length
    await request(own).post('/api/auth/forgot-password').send({ email })
    const mail = await waitForMail(outbox, before + 1)
    expect(mail.subject).toBe('GO SPAce: reset your password / ตั้งรหัสผ่านใหม่')
    expect(mail.text).toContain('expires in 30 minutes')
    expect(mail.text).toContain('หมดอายุภายใน 30 นาที')
  })

  it('logs the request: user_id for an account, attempted_email (no user) for an unknown email', async () => {
    const email = testEmail('log')
    const userId = await registerUser(app, email)
    await forgot(email)
    const unknown = testEmail('unknown')
    await forgot(unknown)
    expect(await logActions(userId)).toContain('password_reset_requested')
    const { rows } = await appPool.query<{ action: string; user_id: number | null }>('select action, user_id from app.user_activity_logs where attempted_email = $1', [unknown])
    expect(rows).toEqual([{ action: 'password_reset_requested', user_id: null }])
  })

  it('rejects a malformed email with a validation error', async () => {
    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'not-an-email' })
    expect(res.status).toBe(400)
    expect(res.body.fields).toEqual({ email: 'invalidEmail' })
  })
})

describe('POST /api/auth/reset-password', () => {
  it('rejects a wrong or malformed token with the same generic error', async () => {
    for (const token of ['A'.repeat(43), 'short', '']) {
      const res = await request(app).post('/api/auth/reset-password').send({ token, new_password: NEW_PASSWORD })
      expect(res.status).toBe(400)
      expect(res.body.code).toBe('INVALID_RESET_TOKEN')
    }
  })

  it('rejects an expired token', async () => {
    const email = testEmail('expired')
    const userId = await registerUser(app, email)
    const before = outbox.length
    await forgot(email)
    const token = tokenFromMail(await waitForMail(outbox, before + 1))
    await appPool.query("update app.password_reset_tokens set expires_at = localtimestamp - interval '1 minute' where user_id = $1", [userId])
    const res = await request(app).post('/api/auth/reset-password').send({ token, new_password: NEW_PASSWORD })
    expect(res.status).toBe(400)
    expect(res.body.code).toBe('INVALID_RESET_TOKEN')
    expect((await login(app, email, STRONG_PASSWORD)).status).toBe(200) // password unchanged
  })

  it('makes an older link stop working once a newer one is requested', async () => {
    const email = testEmail('older')
    await registerUser(app, email)
    const before = outbox.length
    await forgot(email)
    const first = tokenFromMail(await waitForMail(outbox, before + 1))
    await forgot(email)
    const second = tokenFromMail(await waitForMail(outbox, before + 2))
    const old = await request(app).post('/api/auth/reset-password').send({ token: first, new_password: NEW_PASSWORD })
    expect(old.body.code).toBe('INVALID_RESET_TOKEN')
    const ok = await request(app).post('/api/auth/reset-password').send({ token: second, new_password: NEW_PASSWORD })
    expect(ok.status).toBe(200)
  })

  it('applies the register password rules', async () => {
    const res = await request(app).post('/api/auth/reset-password').send({ token: 'A'.repeat(43), new_password: 'short' })
    expect(res.status).toBe(400)
    expect(res.body.fields).toEqual({ new_password: 'newTooWeak' })
  })

  it('resets the password: old fails, new works, the token cannot be reused, an old session ends, and it is logged', async () => {
    const email = testEmail('reset')
    const userId = await registerUser(app, email)
    const session = await login(app, email, STRONG_PASSWORD)
    expect(session.status).toBe(200)
    expect((await request(app).get('/api/auth/me').set('Cookie', session.cookie!)).status).toBe(200)

    const before = outbox.length
    await forgot(email)
    const token = tokenFromMail(await waitForMail(outbox, before + 1))
    const reset = await request(app).post('/api/auth/reset-password').send({ token, new_password: NEW_PASSWORD })
    expect(reset.status).toBe(200)

    // The JWT issued before the reset no longer works.
    const me = await request(app).get('/api/auth/me').set('Cookie', session.cookie!)
    expect(me.status).toBe(401)
    expect(me.body.code).toBe('UNAUTHENTICATED')

    expect((await login(app, email, STRONG_PASSWORD)).status).toBe(401)
    const fresh = await login(app, email, NEW_PASSWORD)
    expect(fresh.status).toBe(200)
    expect((await request(app).get('/api/auth/me').set('Cookie', fresh.cookie!)).status).toBe(200)

    const reused = await request(app).post('/api/auth/reset-password').send({ token, new_password: 'Another-pass-789' })
    expect(reused.status).toBe(400)
    expect(reused.body.code).toBe('INVALID_RESET_TOKEN')

    const { rows } = await appPool.query<{ used: boolean }>('select used_at is not null as used from app.password_reset_tokens where user_id = $1', [userId])
    expect(rows).toEqual([{ used: true }])
    expect(await logActions(userId)).toEqual(expect.arrayContaining(['password_reset_requested', 'password_reset_completed']))
  })
})

describe('change password ends other sessions', () => {
  it('rejects a JWT issued before the change; the changing browser gets a new working session', async () => {
    const email = testEmail('change')
    await registerUser(app, email)
    const other = await login(app, email, STRONG_PASSWORD)
    const current = await login(app, email, STRONG_PASSWORD)
    const change = await request(app)
      .post('/api/account/password')
      .set('Cookie', current.cookie!)
      .send({ current_password: STRONG_PASSWORD, new_password: NEW_PASSWORD })
    expect(change.status).toBe(200)
    const renewed = (change.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('gospace_session='))!.split(';')[0]

    expect((await request(app).get('/api/auth/me').set('Cookie', other.cookie!)).status).toBe(401)
    expect((await request(app).get('/api/auth/me').set('Cookie', current.cookie!)).status).toBe(401)
    expect((await request(app).get('/api/auth/me').set('Cookie', renewed)).status).toBe(200)
  })
})
