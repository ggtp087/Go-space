import nodemailer, { type Transporter } from 'nodemailer'
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js'

// Outgoing email (password reset links). Settings come from server/.env:
//   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_BASE_URL
// (see .env.example). Without them, and only when NODE_ENV=development, the
// link is printed to the server console instead; never in production.
// Nothing here ever logs SMTP_USER's password (SMTP_PASS).

export type MailLanguage = 'en' | 'th'
export type MailMode = 'smtp' | 'console' | 'disabled'

export type OutgoingMail = { to: string; subject: string; text: string; html?: string }

const DEV_BASE_URL = 'http://localhost:5173'

/** The settings email needs: without one of these nothing is sent. SMTP_USER and SMTP_PASS go together. */
const REQUIRED = ['SMTP_HOST', 'MAIL_FROM', 'APP_BASE_URL'] as const

/** Names (never values) of the email settings that are missing from the environment. */
export function missingMailSettings(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing: string[] = REQUIRED.filter((name) => !env[name]?.trim())
  if (env.SMTP_USER?.trim() && !env.SMTP_PASS) missing.push('SMTP_PASS')
  if (!env.SMTP_USER?.trim() && env.SMTP_PASS) missing.push('SMTP_USER')
  return missing
}

export function mailMode(env: NodeJS.ProcessEnv = process.env): MailMode {
  if (missingMailSettings(env).length === 0) return 'smtp'
  return env.NODE_ENV === 'development' ? 'console' : 'disabled'
}

/**
 * The SMTP connection: port 465 = TLS from the start (secure), 587 = plain
 * then STARTTLS, which is then required. SMTP_SECURE (true/false) overrides
 * the guess from the port.
 */
export function smtpOptions(env: NodeJS.ProcessEnv = process.env): SMTPTransport.Options {
  const port = Number(env.SMTP_PORT?.trim() || 587)
  const secureSetting = env.SMTP_SECURE?.trim().toLowerCase()
  const secure = secureSetting === 'true' ? true : secureSetting === 'false' ? false : port === 465
  return {
    host: env.SMTP_HOST?.trim(),
    port,
    secure,
    requireTLS: !secure,
    auth: env.SMTP_USER?.trim() ? { user: env.SMTP_USER.trim(), pass: env.SMTP_PASS } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  }
}

/** Where reset links point: APP_BASE_URL (the Vite dev server when unset in development). Never the request's Host header. */
export function appBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.APP_BASE_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')
  return env.NODE_ENV === 'development' ? DEV_BASE_URL : ''
}

/** One line for the server's startup log (setting names only, never their values). */
export function describeMailMode(env: NodeJS.ProcessEnv = process.env): string {
  const missing = missingMailSettings(env).join(', ')
  switch (mailMode(env)) {
    case 'smtp': {
      const o = smtpOptions(env)
      return `[mail] SMTP ${o.host}:${o.port} (${o.secure ? 'TLS' : 'STARTTLS'}); reset links → ${appBaseUrl(env)}`
    }
    case 'console':
      return `[mail] Email is not configured (missing ${missing} in server/.env): password reset links are printed to this console instead (${appBaseUrl(env)})`
    case 'disabled':
      return `[mail] Email is not configured (missing ${missing} in server/.env): password reset emails cannot be sent`
  }
}

type Deliver = (mail: OutgoingMail) => Promise<void>

let transporter: Transporter | null = null

const deliverSmtp: Deliver = async (mail) => {
  transporter ??= nodemailer.createTransport(smtpOptions())
  await transporter.sendMail({ from: process.env.MAIL_FROM, ...mail })
}

const deliverConsole: Deliver = async (mail) => {
  console.info(`[mail] (development, not sent) to ${mail.to}: ${mail.subject}\n${mail.text}`)
}

let deliveryOverride: Deliver | null = null

/** Tests capture mail instead of sending it (a fake transport). */
export function setMailDeliveryForTests(deliver: Deliver | null): void {
  deliveryOverride = deliver
}

export async function sendMail(mail: OutgoingMail): Promise<void> {
  if (deliveryOverride) return deliveryOverride(mail)
  const mode = mailMode()
  if (mode === 'smtp') return deliverSmtp(mail)
  if (mode === 'console') return deliverConsole(mail)
  console.error(`[mail] not sent to ${mail.to}: email is not configured`)
}

// --- Test email (npm --prefix server run mail:test -- you@example.com) --------

export type MailTestResult = { ok: true } | { ok: false; code: string }

/**
 * Sends one test email through the same mailer as password reset. Returns
 * only success or an error code (EAUTH, ESOCKET, ETIMEDOUT, …, or
 * NOT_CONFIGURED); never the server's message, which could echo settings.
 */
export async function sendTestMail(to: string): Promise<MailTestResult> {
  if (!deliveryOverride && mailMode() !== 'smtp') return { ok: false, code: 'NOT_CONFIGURED' }
  const sentAt = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Bangkok' })
  try {
    await sendMail({
      to,
      subject: 'GO SPAce: test email / อีเมลทดสอบ',
      text: [`This is a test email from GO SPAce (${sentAt}, Bangkok time). Email sending works.`, '', `อีเมลทดสอบจาก GO SPAce (${sentAt}) ระบบส่งอีเมลใช้งานได้`, '', ...footerText(null)].join('\n'),
    })
    return { ok: true }
  } catch (error) {
    const e = error as { code?: unknown; responseCode?: unknown }
    const code = typeof e.code === 'string' && e.code ? e.code : 'SEND_FAILED'
    return { ok: false, code: typeof e.responseCode === 'number' ? `${code} (${e.responseCode})` : code }
  }
}

// --- Password reset email -----------------------------------------------------

const FOOTER = {
  en: ['Sent by GO SPAce, a senior project of the Faculty of ICT, Mahidol University.', 'This is an automated message; replies are not read.'],
  th: ['ส่งโดย GO SPAce โครงงานของคณะเทคโนโลยีสารสนเทศและการสื่อสาร มหาวิทยาลัยมหิดล', 'อีเมลนี้ส่งโดยอัตโนมัติ ไม่มีผู้อ่านอีเมลตอบกลับ'],
}

function footerText(language: MailLanguage | null): string[] {
  return language === null ? [...FOOTER.en, ...FOOTER.th] : FOOTER[language]
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

type Block = { lead: string; open: string; expiry: string; ignore: string }

function resetBlock(language: MailLanguage, minutes: number, expiresAt: { date: string; time: string }): Block {
  const [y, m, d] = expiresAt.date.split('-')
  if (language === 'th')
    return {
      lead: 'มีคำขอตั้งรหัสผ่านใหม่สำหรับบัญชี GO SPAce ของคุณ',
      open: 'เปิดลิงก์นี้เพื่อตั้งรหัสผ่านใหม่:',
      expiry: `ลิงก์ใช้ได้ครั้งเดียว และจะหมดอายุภายใน ${minutes} นาที (${d}/${m}/${Number(y) + 543} เวลา ${expiresAt.time} น.)`,
      ignore: 'หากคุณไม่ได้ขอตั้งรหัสผ่านใหม่ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้',
    }
  return {
    lead: 'Someone asked to reset the password of your GO SPAce account.',
    open: 'Open this link to choose a new password:',
    expiry: `The link works once and expires in ${minutes} minutes (${d}/${m}/${y} at ${expiresAt.time}, Bangkok time).`,
    ignore: "If you didn't ask for this, you can ignore this email; your password stays the same.",
  }
}

const SUBJECT = { en: 'GO SPAce: reset your password', th: 'GO SPAce: ตั้งรหัสผ่านใหม่' }

/**
 * The reset email, plain text + simple HTML: in the language the user had
 * selected, or in both (English, then Thai) when it is not known. Says the
 * link works once and when it expires (Bangkok time; Buddhist-era year in
 * Thai). The link is built by the caller from APP_BASE_URL.
 */
export function passwordResetMail(to: string, link: string, expiresAt: { date: string; time: string }, minutes: number, language: MailLanguage | null): OutgoingMail {
  const languages: MailLanguage[] = language === null ? ['en', 'th'] : [language]
  const blocks = languages.map((l) => resetBlock(l, minutes, expiresAt))
  const subject = language === null ? `${SUBJECT.en} / ตั้งรหัสผ่านใหม่` : SUBJECT[language]

  const text = [...blocks.flatMap((b, i) => [...(i > 0 ? ['', '—', ''] : []), b.lead, '', b.open, link, '', b.expiry, b.ignore]), '', '--', ...footerText(language)].join('\n')

  const p = (s: string) => `<p style="margin:0 0 12px">${escapeHtml(s)}</p>`
  const button = (label: string) =>
    `<p style="margin:0 0 12px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#166534;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-weight:600">${escapeHtml(label)}</a></p>` +
    `<p style="margin:0 0 12px;font-size:12px;color:#4b5563;word-break:break-all">${escapeHtml(link)}</p>`
  const buttonLabel = { en: 'Choose a new password', th: 'ตั้งรหัสผ่านใหม่' }
  const html = [
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#111827;font-size:14px;line-height:1.5">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px">',
    '<p style="margin:0 0 16px;font-weight:700;font-size:16px;color:#14532d">GO SPAce</p>',
    ...blocks.map((b, i) => `${i > 0 ? '<hr style="border:0;border-top:1px solid #e5e7eb;margin:20px 0">' : ''}${p(b.lead)}${p(b.open)}${button(buttonLabel[languages[i]])}${p(b.expiry)}${p(b.ignore)}`),
    `<p style="margin:20px 0 0;font-size:12px;color:#6b7280">${footerText(language).map(escapeHtml).join('<br>')}</p>`,
    '</div></body></html>',
  ].join('')

  return { to, subject, text, html }
}
