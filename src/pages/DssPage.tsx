import { InDevelopmentPage } from '../components/layout/InDevelopmentPage'
import { useLanguage } from '../i18n/LanguageContext'

/** Decision Support (DSS): which sub-districts need action first, and why. Shell only for now. */
export function DssPage() {
  const { t } = useLanguage()
  return <InDevelopmentPage title={t.pages.dssTitle} description={t.pages.dssDescription} />
}
