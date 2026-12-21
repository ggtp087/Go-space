import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ReportDocument } from '../components/reports/ReportDocument'
import '../components/reports/report.css'
import { getAvailableYears } from '../data/api/store'
import { parseReportParams } from '../data/reports'
import { FixedLanguageProvider } from '../i18n/LanguageProvider'
import { useLanguage } from '../i18n/LanguageContext'

function InvalidParams() {
  const { t } = useLanguage()
  useEffect(() => {
    document.documentElement.dataset.reportError = 'Invalid report parameters'
    return () => {
      delete document.documentElement.dataset.reportError
    }
  }, [])
  return (
    <p className="report-error" role="alert">
      {t.reports.loadError}
    </p>
  )
}

/**
 * /reports/print?scope=&code=&year=&lang= — the A4 report on its own (no app
 * shell), in the report's language whatever the app's setting. The server
 * renders this page to PDF; /reports shows it as the preview.
 */
export function ReportPrintPage() {
  const [search] = useSearchParams()
  const params = parseReportParams(search, getAvailableYears())
  const [generatedAt] = useState(() => new Date())
  useEffect(() => {
    document.body.classList.add('report-print-body')
    return () => document.body.classList.remove('report-print-body')
  }, [])
  if (!params) return <InvalidParams />
  return (
    <FixedLanguageProvider language={params.lang}>
      <ReportDocument key={`${params.scope}:${params.code}:${params.year}:${params.lang}`} params={params} generatedAt={generatedAt} />
    </FixedLanguageProvider>
  )
}
