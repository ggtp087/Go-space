import { useEffect, useState, type ReactNode } from 'react'
import { ApiError } from '../../data/api/client'
import { ensureApiStore, isApiStoreLoaded } from '../../data/api/store'
import { useLanguage } from '../../i18n/LanguageContext'
import { YearProvider } from '../../state/YearProvider'

type GateState = { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string }

/**
 * The app's results for every year (/api/years, /api/results) need a
 * session, so they load here, after sign-in, once per page load. Pages then
 * read them synchronously (data/api/store.ts) and share the selected year.
 * A 401 is handled by AuthProvider (back to /login); any other failure shows
 * an error with a retry button. There is no offline or fallback data.
 */
export function ApiDataGate({ children }: { children: ReactNode }) {
  const { t } = useLanguage()
  const [state, setState] = useState<GateState>(() => (isApiStoreLoaded() ? { status: 'ready' } : { status: 'loading' }))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (isApiStoreLoaded()) return
    let cancelled = false
    ensureApiStore().then(
      () => {
        if (cancelled) return
        setState({ status: 'ready' })
        if (import.meta.env.DEV) void import('../../data/equationInputs.devcheck').then(({ runEquationInputChecks }) => runEquationInputChecks())
      },
      (error: unknown) => {
        if (cancelled || (error instanceof ApiError && error.status === 401)) return
        console.error('[api] initial load failed', error)
        setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [attempt])

  if (state.status === 'loading')
    return (
      <div role="status" className="flex min-h-screen items-center justify-center bg-bg text-[13px] text-slate">
        {t.common.loading}
      </div>
    )
  if (state.status === 'error')
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-6">
        <div role="alert" className="max-w-md rounded-[14px] border border-line bg-card p-6 text-center shadow-card">
          <p className="text-[15px] font-bold text-ink">{t.common.apiErrorTitle}</p>
          <p className="mt-2 text-[12.5px] text-slate">{t.common.apiErrorBody}</p>
          <p className="mt-2 text-[11px] text-mist">{state.message}</p>
          <button
            type="button"
            onClick={() => {
              setState({ status: 'loading' })
              setAttempt((n) => n + 1)
            }}
            className="mt-4 inline-flex h-10 items-center rounded-[9px] bg-green-700 px-4 text-[13.5px] font-semibold text-white"
          >
            {t.common.retry}
          </button>
        </div>
      </div>
    )
  return <YearProvider>{children}</YearProvider>
}
