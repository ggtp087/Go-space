import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { ApiError, apiSend } from '../data/api/client'
import { useLanguage } from '../i18n/LanguageContext'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type RequestError = 'emailInvalid' | 'rateLimited' | 'requestFailed'

/**
 * Step 1 of the password reset: ask for an emailed link. The server answers
 * the same way whether or not the email has an account, so this page always
 * shows the same "if an account exists…" message after sending.
 */
export function ForgotPasswordPage() {
  const { t, language } = useLanguage()
  const copy = t.auth.resetPassword
  const [email, setEmail] = useState('')
  const [error, setError] = useState<RequestError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    if (!EMAIL.test(email.trim())) {
      setError('emailInvalid')
      document.getElementById('forgot-email')?.focus()
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      // The email is written in the language currently selected in the app.
      await apiSend('POST', 'auth/forgot-password', { email: email.trim(), language })
      setSent(true)
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.code === 'RATE_LIMITED'
          ? 'rateLimited'
          : caught instanceof ApiError && caught.fields?.email
            ? 'emailInvalid'
            : 'requestFailed',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <BackToSignIn label={copy.backToSignIn} />

      <h2 className="text-2xl font-bold text-ink">{copy.requestTitle}</h2>
      <p className="mb-7 mt-1.5 text-[13.5px] leading-relaxed text-slate">{copy.requestSubtitle}</p>

      {sent ? (
        <div role="status" className="rounded-[9px] border border-green-100 bg-green-50 px-3.5 py-3 text-[13px] text-green-800">
          <p className="font-semibold">{copy.requestSent}</p>
          <p className="mt-1">{copy.requestSentHint}</p>
        </div>
      ) : (
        <>
          {error && error !== 'emailInvalid' && (
            <p role="alert" className="mb-5 rounded-[9px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-semibold text-red-600">
              {copy[error]}
            </p>
          )}
          <form className="space-y-[18px]" noValidate onSubmit={handleSubmit}>
            <Input
              id="forgot-email"
              label={copy.emailLabel}
              type="email"
              name="email"
              autoComplete="username"
              placeholder={copy.emailPlaceholder}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                if (error === 'emailInvalid') setError(null)
              }}
              error={error === 'emailInvalid' ? copy.emailInvalid : undefined}
              icon={<MailIcon />}
            />
            <Button type="submit" variant="primary" fullWidth icon={<ArrowRightIcon />} aria-disabled={submitting}>
              {submitting ? copy.sending : copy.sendResetLinkButton}
            </Button>
          </form>
        </>
      )}
    </div>
  )
}

export function BackToSignIn({ label }: { label: string }) {
  return (
    <Link to="/login" className="mb-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-green-700">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="15 6 9 12 15 18" />
      </svg>
      {label}
    </Link>
  )
}

function MailIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </svg>
  )
}

function ArrowRightIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  )
}
