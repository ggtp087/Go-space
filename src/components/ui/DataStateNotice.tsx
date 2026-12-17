import { useLanguage } from '../../i18n/LanguageContext'
import { formatYear } from '../../i18n/formatYear'
import type { Year } from '../../data/years'

/** The empty state where a year's numbers would go: "no data for this year". Never a 0. */
export function DataStateNotice({ year, className = '' }: { year: Year; className?: string }) {
  const { t, language } = useLanguage()
  const yearText = formatYear(year, language)
  return (
    <div role="status" className={`rounded-lg border border-dashed border-line-2 p-4 text-center ${className}`}>
      <p className="text-[13px] font-semibold text-ink">{t.common.noDataTitle}</p>
      <p className="mt-1 text-[12px] text-slate">{t.common.noDataBody.replaceAll('{year}', yearText)}</p>
    </div>
  )
}
