import { InDevelopmentPage } from '../components/layout/InDevelopmentPage'
import { useLanguage } from '../i18n/LanguageContext'

/** Reports: a PDF summary of a sub-district, district or Bangkok for a year. Shell only for now. */
export function ReportsPage() {
  const { t } = useLanguage()
  return <InDevelopmentPage title={t.pages.reportsTitle} description={t.pages.reportsDescription} />
}
