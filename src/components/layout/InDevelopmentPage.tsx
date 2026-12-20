import { useLanguage } from '../../i18n/LanguageContext'

/**
 * A main section that is not built yet: the usual page title and one-line
 * description, then a clear "in development" empty state. No data, no API calls.
 */
export function InDevelopmentPage({ title, description }: { title: string; description: string }) {
  const { t } = useLanguage()
  return (
    <div className="flex-1 overflow-auto p-10">
      <h1 className="text-2xl font-bold text-ink">{title}</h1>
      <p className="mt-1.5 max-w-2xl text-[13.5px] text-slate">{description}</p>

      <div
        role="status"
        className="mt-8 flex flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-card px-6 py-16 text-center"
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-green-50 text-green-700" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
            <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" />
          </svg>
        </span>
        <p className="mt-4 text-[15px] font-bold text-ink">{t.pages.inDevelopmentTitle}</p>
        <p className="mt-1 max-w-md text-[13px] text-slate">{t.pages.inDevelopmentText}</p>
      </div>
    </div>
  )
}
