import nodemailer, { type Transporter } from 'nodemailer'

// Outgoing email (password reset links). SMTP settings come from server/.env:
// SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_BASE_URL.
// Without SMTP, and only when NODE_ENV=development, the link is printed to
// the server console instead — never in production.

export type MailLanguage = 'en' | 'th'
export type MailMode = 'smtp' | 'console' | 'disabled'

export type OutgoingMail = { to: string; subject: string; text: string }

const DEV_BASE_URL = 'http://localhost:5173'

export function mailMode(): MailMode {
  const env = process.env
  if (env.SMTP_HOST && env.MAIL_FROM && env.APP_BASE_URL) return 'smtp'
  return env.NODE_ENV === 'development' ? 'console' : 'disabled'
}

/** Where reset links point (APP_BASE_URL; the Vite dev server when unset in development). */
export function appBaseUrl(): string {
  const configured = process.env.APP_BASE_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')
  return process.env.NODE_ENV === 'development' ? DEV_BASE_URL : ''
}

/** One line for the server's startup log. */
export function describeMailMode(): string {
  switch (mailMode()) {
    case 'smtp':
      return `[mail] SMTP ${process.env.SMTP_HOST}:${process.env.SMTP_PORT ?? 587}; reset links → ${appBaseUrl()}`
    case 'console':
      return `[mail] SMTP not configured — development mode: password reset links are printed to this console (${appBaseUrl()})`
    case 'disabled':
      return '[mail] SMTP not configured — password reset emails cannot be sent (set SMTP_* in server/.env)'
  }
}

type Deliver = (mail: OutgoingMail) => Promise<void>

let transporter: Transporter | null = null

const deliverSmtp: Deliver = async (mail) => {
  transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  })
  await transporter.sendMail({ from: process.env.MAIL_FROM, ...mail })
}

const deliverConsole: Deliver = async (mail) => {
  console.info(`[mail] (development, not sent) to ${mail.to}: ${mail.subject}\n${mail.text}`)
}

let deliveryOverride: Deliver | null = null

/** Tests capture mail instead of sending it. */
export function setMailDeliveryForTests(deliver: Deliver | null): void {
  deliveryOverride = deliver
}

export async function sendMail(mail: OutgoingMail): Promise<void> {
  if (deliveryOverride) return deliveryOverride(mail)
  const mode = mailMode()
  if (mode === 'smtp') return deliverSmtp(mail)
  if (mode === 'console') return deliverConsole(mail)
  console.error(`[mail] not sent to ${mail.to}: SMTP is not configured`)
}

// --- Password reset email -----------------------------------------------------

/**
 * The reset email: plain, short, in the language the user had selected, with
 * the link and when it expires (Bangkok time; Buddhist-era year in Thai).
 */
export function passwordResetMail(to: string, link: string, expiresAt: { date: string; time: string }, minutes: number, language: MailLanguage): OutgoingMail {
  const [y, m, d] = expiresAt.date.split('-')
  if (language === 'th') {
    return {
      to,
      subject: 'GO SPAce: ตั้งรหัสผ่านใหม่',
      text: [
        'มีคำขอตั้งรหัสผ่านใหม่สำหรับบัญชี GO SPAce ของคุณ',
        '',
        'เปิดลิงก์นี้เพื่อตั้งรหัสผ่านใหม่:',
        link,
        '',
        `ลิงก์ใช้ได้ครั้งเดียว และจะหมดอายุภายใน ${minutes} นาที (${d}/${m}/${Number(y) + 543} เวลา ${expiresAt.time} น.)`,
        'หากคุณไม่ได้ขอตั้งรหัสผ่านใหม่ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้',
      ].join('\n'),
    }
  }
  return {
    to,
    subject: 'GO SPAce: reset your password',
    text: [
      'Someone asked to reset the password of your GO SPAce account.',
      '',
      'Open this link to choose a new password:',
      link,
      '',
      `The link works once and expires in ${minutes} minutes (${d}/${m}/${y} at ${expiresAt.time}, Bangkok time).`,
      "If you didn't ask for this, you can ignore this email; your password stays the same.",
    ].join('\n'),
  }
}
