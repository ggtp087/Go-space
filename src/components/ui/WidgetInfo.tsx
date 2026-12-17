import { useLanguage } from '../../i18n/LanguageContext'
import type { Strings } from '../../i18n/strings'
import { InfoTooltip } from './InfoTooltip'

export type WidgetInfoId = keyof Strings['info']['widgets']

/** The ⓘ "What is this for?" tooltip for one widget, its text from strings.ts (info.widgets). */
export function WidgetInfo({ id, name, className }: { id: WidgetInfoId; /** The widget's visible title, for the button's accessible name. */ name: string; className?: string }) {
  const { t } = useLanguage()
  const content: { answers: string; decides: string; equation?: string } = t.info.widgets[id]
  return (
    <InfoTooltip
      answers={content.answers}
      decides={content.decides}
      equation={content.equation}
      buttonLabel={t.info.buttonLabel.replace('{name}', name)}
      answersLabel={t.info.answersLabel}
      decidesLabel={t.info.decidesLabel}
      className={className}
    />
  )
}
