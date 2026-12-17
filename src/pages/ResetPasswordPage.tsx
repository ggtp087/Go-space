import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Input } from '../components/ui/Input'
import { ApiError, apiSend } from '../data/api/client'
import { useLanguage } from '../i18n/LanguageContext'
import { useAuth } from '../state/AuthContext'
import { BackToSignIn } from './ForgotPasswordPage'
import type { LoginLocationState } from './LoginPage'

type Field = 'next' | 'confirm'
type FieldError = 'newTooWeak' | 'confirmMismatch'

const FIELD_IDS: Record<Field, string> = { next: 'reset-new-password', confirm: 'reset-confirm-password' }
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/

// The same rule as registration and change password: 10–128 characters with a number and a symbol.
function validate(values: Record<Field, string>): Record<Field, FieldError | null> {
  const strong = values.next.length >= 10 && values.next.length <= 128 && /\d/.test(values.next) && /[^A-Za-z0-9]/.test(values.next)
  return { next: strong ? null : 'newTooWeak', confirm: values.confirm === values.next ? null : 'confirmMismatch' }
}

/**
 * Step 2 of the password reset, opened from the emailed link
 * (/reset-password?token=…). The token is read once and removed from the
 * address bar, so it doesn't stay in the browser history. A missing, wrong,
 * used or expired token shows one generic message with a way to ask again.
 */
export function ResetPasswordPage() {
  const { t } = useLanguage()
  const copy = t.auth.resetPassword
  const location = useLocation()
  const navigate = useNavigate()
  const { sessionEnded } = useAuth()
  const [token] = useState(() => new URLSearchParams(location.search).get('token') ?? '')
  const [invalidLink, setInvalidLink] = useState(() => !TOKEN_FORMAT.test(token))
  const [values, setValues] = useState<Record<Field, string>>({ next: '', confirm: '' })
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const submitButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (location.search) navigate('/reset-password', { replace: true })
  }, [location.search, navigate])

  const errors = validate(values)
  const errorText = (field: Field) => {
    const error = errors[field]
    return submitAttempted && error ? copy[error] : undefined
  }
  const setField = (field: Field) => (event: ChangeEvent<HTMLInputElement>) => setValues((current) => ({ ...current, [field]: event.target.value }))

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitAttempted(true)
    setSaveFailed(false)
    const firstInvalid = (['next', 'confirm'] as const).find((field) => errors[field])
    if (firstInvalid) {
      document.getElementById(FIELD_IDS[firstInvalid])?.focus()
      return
    }
    setConfirmOpen(true)
  }

  async function confirmSave() {
    try {
      await apiSend('POST', 'auth/reset-password', { token, new_password: values.next })
    } catch (error) {
      setConfirmOpen(false)
      if (error instanceof ApiError && error.code === 'INVALID_RESET_TOKEN') setInvalidLink(true)
      else if (error instanceof ApiError && error.fields?.new_password) setSubmitAttempted(true)
      else {
        console.error('[reset-password]', error)
        setSaveFailed(true)
      }
      return
    }
    // The reset ended every session, including this browser's (if it was
    // signed in): mirror that before going to the login page, or /login would
    // bounce a still-"signed in" client straight on to the map.
    sessionEnded()
    const state: LoginLocationState = { passwordReset: true }
    navigate('/login', { replace: true, state })
  }

  if (invalidLink) {
    return (
      <div>
        <BackToSignIn label={copy.backToSignIn} />
        <div role="alert" className="rounded-[9px] border border-red-200 bg-red-50 px-4 py-3.5">
          <h2 className="text-[17px] font-bold text-red-700">{copy.invalidLinkTitle}</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-red-700">{copy.invalidLinkText}</p>
        </div>
        <Link
          to="/forgot-password"
          className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-green-700 px-4 text-[14px] font-semibold text-white hover:bg-green-800"
        >
          {copy.requestNewLink}
        </Link>
      </div>
    )
  }

  return (
    <div>
      <BackToSignIn label={copy.backToSignIn} />

      <h2 className="text-2xl font-bold text-ink">{copy.setTitle}</h2>
      <p className="mb-7 mt-1.5 text-[13.5px] leading-relaxed text-slate">{copy.setSubtitle}</p>

      {saveFailed && (
        <p role="alert" className="mb-5 rounded-[9px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-semibold text-red-600">
          {copy.saveFailed}
        </p>
      )}

      <form className="space-y-[18px]" noValidate onSubmit={handleSubmit}>
        <Input
          id={FIELD_IDS.next}
          label={copy.newPasswordLabel}
          type="password"
          autoComplete="new-password"
          placeholder={copy.newPasswordPlaceholder}
          value={values.next}
          onChange={setField('next')}
          error={errorText('next')}
          showPasswordToggle
        />
        <Input
          id={FIELD_IDS.confirm}
          label={copy.confirmPasswordLabel}
          type="password"
          autoComplete="new-password"
          placeholder={copy.confirmPasswordPlaceholder}
          value={values.confirm}
          onChange={setField('confirm')}
          error={errorText('confirm')}
          showPasswordToggle
        />
        <Button ref={submitButtonRef} type="submit" variant="primary" fullWidth>
          {copy.saveButton}
        </Button>
      </form>

      {/* Never shows the password itself. Same dialog as change password. */}
      <ConfirmDialog
        open={confirmOpen}
        title={copy.confirmTitle}
        description={copy.confirmDescription}
        confirmLabel={copy.confirmButton}
        busyLabel={copy.saving}
        cancelLabel={copy.cancel}
        onConfirm={confirmSave}
        onCancel={() => setConfirmOpen(false)}
        returnFocusRef={submitButtonRef}
      />
    </div>
  )
}
