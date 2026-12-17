import { afterAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { setMailDeliveryForTests } from '../src/mailer.js'
import { captureMail, cleanupTestUsers, testEmail } from './helpers.js'

// Low limits, so the 429s are reached quickly; each app has its own counters.
captureMail()

afterAll(async () => {
  await cleanupTestUsers()
  setMailDeliveryForTests(null)
})

describe('password reset rate limits', () => {
  it('limits requests per email address', async () => {
    const app = createApp({ passwordResetLimits: { perIp: 100, perEmail: 2, resetPerIp: 100 } })
    const email = testEmail('limit-email')
    const send = () => request(app).post('/api/auth/forgot-password').send({ email })
    expect((await send()).status).toBe(200)
    expect((await send()).status).toBe(200)
    const limited = await send()
    expect(limited.status).toBe(429)
    expect(limited.body.code).toBe('RATE_LIMITED')
    // Another address is still allowed.
    expect((await request(app).post('/api/auth/forgot-password').send({ email: testEmail('limit-other') })).status).toBe(200)
  })

  it('limits requests per IP, whatever the email', async () => {
    const app = createApp({ passwordResetLimits: { perIp: 2, perEmail: 100, resetPerIp: 100 } })
    const send = () => request(app).post('/api/auth/forgot-password').send({ email: testEmail('limit-ip') })
    expect((await send()).status).toBe(200)
    expect((await send()).status).toBe(200)
    expect((await send()).status).toBe(429)
  })

  it('limits reset attempts per IP', async () => {
    const app = createApp({ passwordResetLimits: { perIp: 100, perEmail: 100, resetPerIp: 2 } })
    const send = () => request(app).post('/api/auth/reset-password').send({ token: 'A'.repeat(43), new_password: 'Brand-new-pass-456' })
    expect((await send()).status).toBe(400)
    expect((await send()).status).toBe(400)
    expect((await send()).status).toBe(429)
  })
})
