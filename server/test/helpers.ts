import { randomBytes } from 'node:crypto'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import type { Express } from 'express'
import { passwordChangedStamp, SESSION_COOKIE } from '../src/auth.js'
import { appPool } from '../src/db.js'
import { setMailDeliveryForTests, type OutgoingMail } from '../src/mailer.js'

export const TEST_EMAIL_DOMAIN = '@example.test'
export const STRONG_PASSWORD = 'Original-pass-123'
export const NEW_PASSWORD = 'Brand-new-pass-456'

/** A unique address for this run, recognisable for cleanup. */
export function testEmail(label: string): string {
  return `gospace-test-${label}-${randomBytes(4).toString('hex')}${TEST_EMAIL_DOMAIN}`
}

/** Captures outgoing mail instead of sending it. */
export function captureMail(): OutgoingMail[] {
  const outbox: OutgoingMail[] = []
  setMailDeliveryForTests(async (mail) => {
    outbox.push(mail)
  })
  return outbox
}

/** The reset link's token from a captured email. */
export function tokenFromMail(mail: OutgoingMail): string {
  const match = /\/reset-password\?token=([A-Za-z0-9_-]+)/.exec(mail.text)
  if (!match) throw new Error(`no reset link in: ${mail.text}`)
  return match[1]
}

/** Waits for the background email of a forgot-password request. */
export async function waitForMail(outbox: OutgoingMail[], count: number): Promise<OutgoingMail> {
  for (let i = 0; i < 50 && outbox.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 20))
  if (outbox.length < count) throw new Error(`expected ${count} emails, got ${outbox.length}`)
  return outbox[count - 1]
}

export async function registerUser(app: Express, email: string, password = STRONG_PASSWORD): Promise<number> {
  const { rows } = await appPool.query<{ department_id: number; position_id: number }>(
    'select (select min(department_id) from app.departments) as department_id, (select min(position_id) from app.positions) as position_id',
  )
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      email,
      password,
      first_name_th: 'ทดสอบ',
      last_name_th: 'ระบบ',
      first_name_en: 'Test',
      last_name_en: 'User',
      department_id: rows[0].department_id,
      position_id: rows[0].position_id,
    })
  if (res.status !== 200 && res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`)
  const user = await appPool.query<{ user_id: number }>('select user_id from app.users where email = $1', [email])
  return user.rows[0].user_id
}

/** The session cookie from a successful sign-in. */
export async function login(app: Express, email: string, password: string): Promise<{ status: number; cookie: string | null }> {
  const res = await request(app).post('/api/auth/login').send({ email, password })
  const setCookie = res.headers['set-cookie'] as unknown as string[] | undefined
  const cookie = setCookie?.find((c) => c.startsWith('gospace_session='))?.split(';')[0] ?? null
  return { status: res.status, cookie }
}

/** Deletes every test account of this run (tokens and profiles cascade) and their log rows, incl. attempted_email rows. */
export async function cleanupTestUsers(): Promise<void> {
  const pattern = `gospace-test-%${TEST_EMAIL_DOMAIN}`
  await appPool.query(
    `delete from app.user_activity_logs
      where user_id in (select user_id from app.users where email like $1)
         or attempted_email like $1`,
    [pattern],
  )
  await appPool.query('delete from app.users where email like $1', [pattern])
}

/**
 * A session cookie for the first existing user, signed here with the same
 * claims as startSession — for read-only API tests that must not create
 * accounts or write sign-in logs.
 */
export async function signedSessionCookie(): Promise<string> {
  const { rows } = await appPool.query<{ user_id: number }>('select user_id from app.users order by user_id limit 1')
  if (!rows[0]) throw new Error('These tests need one existing user in app.users')
  const pwc = await passwordChangedStamp(appPool, rows[0].user_id)
  const token = jwt.sign({ sub: String(rows[0].user_id), pwc }, process.env.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '5m' })
  return `${SESSION_COOKIE}=${token}`
}
