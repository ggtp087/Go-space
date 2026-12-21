import { afterEach, describe, expect, it } from 'vitest'
import { describeMailMode, mailMode, missingMailSettings, passwordResetMail, sendTestMail, setMailDeliveryForTests, smtpOptions, type OutgoingMail } from '../src/mailer.js'

// The mailer with a fake transport: nothing is ever sent from these tests
// (test/setup.ts also removes every SMTP_* setting).

afterEach(() => setMailDeliveryForTests(null))

const LINK = 'https://gospace.example.test/reset-password?token=AbC_123-xyz'
const EXPIRES = { date: '2026-12-21', time: '21:30' }
const PUBLISHER = /CPUD|BMA|Bangkok Metropolitan Administration|City Planning|กทม|กรุงเทพมหานคร|สำนักการวางผัง/

describe('password reset email', () => {
  it('English: subject, link, works once, expires in 30 minutes, plain text + HTML', () => {
    const mail = passwordResetMail('planner@example.test', LINK, EXPIRES, 30, 'en')
    expect(mail.subject).toBe('GO SPAce: reset your password')
    expect(mail.text).toContain(`Open this link to choose a new password:\n${LINK}`)
    expect(mail.text).toContain('The link works once and expires in 30 minutes (21/12/2026 at 21:30, Bangkok time).')
    expect(mail.text).toContain('Sent by GO SPAce, a senior project of the Faculty of ICT, Mahidol University.')
    expect(mail.text).not.toMatch(/[฀-๿]/) // no Thai when the user chose English
    expect(mail.html).toContain(`href="${LINK}"`)
    expect(mail.html).toContain('expires in 30 minutes')
    expect(mail.html).toMatch(/^<!doctype html>/)
  })

  it('Thai: Buddhist-era date, works once, 30 minutes', () => {
    const mail = passwordResetMail('planner@example.test', LINK, EXPIRES, 30, 'th')
    expect(mail.subject).toBe('GO SPAce: ตั้งรหัสผ่านใหม่')
    expect(mail.text).toContain('ลิงก์ใช้ได้ครั้งเดียว และจะหมดอายุภายใน 30 นาที (21/12/2569 เวลา 21:30 น.)')
    expect(mail.text).toContain('ส่งโดย GO SPAce โครงงานของคณะเทคโนโลยีสารสนเทศและการสื่อสาร มหาวิทยาลัยมหิดล')
    expect(mail.html).toContain('ตั้งรหัสผ่านใหม่')
  })

  it('both languages when the language is not known (English first)', () => {
    const mail = passwordResetMail('planner@example.test', LINK, EXPIRES, 30, null)
    expect(mail.subject).toBe('GO SPAce: reset your password / ตั้งรหัสผ่านใหม่')
    expect(mail.text.indexOf('expires in 30 minutes')).toBeLessThan(mail.text.indexOf('หมดอายุภายใน 30 นาที'))
    expect(mail.text.split(LINK)).toHaveLength(3) // the link once per language
  })

  it('never suggests the CPUD or the BMA sent it', () => {
    for (const language of ['en', 'th', null] as const) {
      const mail = passwordResetMail('planner@example.test', LINK, EXPIRES, 30, language)
      expect(`${mail.subject} ${mail.text} ${mail.html}`).not.toMatch(PUBLISHER)
    }
  })

  it('escapes the link in the HTML', () => {
    const mail = passwordResetMail('a@example.test', 'https://app.test/reset-password?token=a"b<c', EXPIRES, 30, 'en')
    expect(mail.html).toContain('href="https://app.test/reset-password?token=a&quot;b&lt;c"')
    expect(mail.html).not.toContain('a"b<c')
  })
})

describe('settings', () => {
  const GMAIL = { SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'project@gmail.com', SMTP_PASS: 'abcd efgh ijkl mnop', MAIL_FROM: 'GO SPAce <project@gmail.com>', APP_BASE_URL: 'http://localhost:5173' }

  it('names what is missing (names only) and falls back to the console in development', () => {
    expect(missingMailSettings({})).toEqual(['SMTP_HOST', 'MAIL_FROM', 'APP_BASE_URL'])
    expect(missingMailSettings({ ...GMAIL, SMTP_PASS: '' })).toEqual(['SMTP_PASS'])
    expect(missingMailSettings(GMAIL)).toEqual([])
    expect(mailMode({ NODE_ENV: 'development' })).toBe('console')
    expect(mailMode({ NODE_ENV: 'production' })).toBe('disabled')
    expect(mailMode({ ...GMAIL, NODE_ENV: 'production' })).toBe('smtp')
    expect(describeMailMode({ NODE_ENV: 'development' })).toBe(
      '[mail] Email is not configured (missing SMTP_HOST, MAIL_FROM, APP_BASE_URL in server/.env): password reset links are printed to this console instead (http://localhost:5173)',
    )
  })

  it('465 = TLS from the start, 587 = STARTTLS (required); SMTP_SECURE overrides', () => {
    expect(smtpOptions({ ...GMAIL, SMTP_PORT: '465' })).toMatchObject({ host: 'smtp.gmail.com', port: 465, secure: true, requireTLS: false })
    expect(smtpOptions({ ...GMAIL, SMTP_PORT: '587' })).toMatchObject({ port: 587, secure: false, requireTLS: true })
    expect(smtpOptions(GMAIL)).toMatchObject({ port: 587, secure: false })
    expect(smtpOptions({ ...GMAIL, SMTP_PORT: '2465', SMTP_SECURE: 'true' })).toMatchObject({ port: 2465, secure: true })
  })

  it('never puts the password in the startup line', () => {
    const line = describeMailMode({ ...GMAIL, SMTP_PORT: '465' })
    expect(line).toBe('[mail] SMTP smtp.gmail.com:465 (TLS); reset links → http://localhost:5173')
    expect(line).not.toContain(GMAIL.SMTP_PASS)
    expect(line).not.toContain(GMAIL.SMTP_USER)
  })
})

describe('test email (mail:test)', () => {
  it('is not sent when email is not configured', async () => {
    expect(await sendTestMail('you@example.test')).toEqual({ ok: false, code: 'NOT_CONFIGURED' })
  })

  it('goes through the same mailer, in both languages, and reports success', async () => {
    const sent: OutgoingMail[] = []
    setMailDeliveryForTests(async (mail) => void sent.push(mail))
    expect(await sendTestMail('you@example.test')).toEqual({ ok: true })
    expect(sent[0]).toMatchObject({ to: 'you@example.test', subject: 'GO SPAce: test email / อีเมลทดสอบ' })
  })

  it('reports only the error code, never the server message', async () => {
    setMailDeliveryForTests(async () => {
      throw Object.assign(new Error('535-5.7.8 Username and Password not accepted for project@gmail.com'), { code: 'EAUTH', responseCode: 535 })
    })
    expect(await sendTestMail('you@example.test')).toEqual({ ok: false, code: 'EAUTH (535)' })
  })
})
