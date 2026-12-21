import { useLanguage } from '../../i18n/LanguageContext'

/**
 * The data source line ("Source: GO SPAce database (…)"), shown the same way
 * everywhere: directly under a card's or panel's title, small muted text.
 * Cards get it with <Card source>, the map's side panel with <SidePanel source>.
 */
export function SourceLine({ className = '' }: { className?: string }) {
  const { t } = useLanguage()
  return (
    <p className={`text-[11.5px] leading-snug text-mist ${className}`} data-source-line>
      {t.common.dataSourceTag}
    </p>
  )
}
