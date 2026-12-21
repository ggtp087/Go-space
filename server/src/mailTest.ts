import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// npm --prefix server run mail:test -- you@example.com
// Sends one test email with the same mailer as password reset. Prints only
// "sent" or an error code, never the SMTP password or any other setting.

const envFile = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(envFile)) process.loadEnvFile(envFile)

const { missingMailSettings, sendTestMail } = await import('./mailer.js')

const HINTS: Record<string, string> = {
  EAUTH: 'the SMTP server refused the sign-in: check SMTP_USER and that SMTP_PASS is a Gmail App Password (16 characters, no spaces), not the account password',
  ESOCKET: 'could not open a secure connection: check SMTP_PORT and SMTP_SECURE (465 + true, or 587 + false)',
  ECONNECTION: 'could not connect: check SMTP_HOST and SMTP_PORT, and the network',
  ETIMEDOUT: 'the connection timed out: check SMTP_HOST, SMTP_PORT and the network',
  EENVELOPE: 'the sender or recipient was refused: check MAIL_FROM and the address you typed',
}

const to = process.argv[2]?.trim()
if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
  console.error('Usage: npm --prefix server run mail:test -- you@example.com')
  process.exit(2)
}
const missing = missingMailSettings()
if (missing.length) {
  console.error(`NOT SENT: email is not configured (missing ${missing.join(', ')} in server/.env)`)
  process.exit(1)
}
const result = await sendTestMail(to)
if (result.ok) {
  console.info(`SENT: test email to ${to}`)
  process.exit(0)
}
const base = result.code.split(' ')[0]
console.error(`FAILED: ${result.code}${HINTS[base] ? ` (${HINTS[base]})` : ''}`)
process.exit(1)
