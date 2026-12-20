import { InfoTooltip } from '../ui/InfoTooltip'
import { useLanguage } from '../../i18n/LanguageContext'
import { labelText } from './dssText'
import type { DssLabel, DssLabelKey } from '../../data/dss'

const CHIP_CLASSES: Record<DssLabelKey, string> = {
  few_ops: 'bg-accent-100 text-accent-700',
  hard_to_reach: 'bg-sky-100 text-sky-800',
  none: 'bg-bg text-slate',
}

/** The cause label as a small pill; sub-districts without a cause get the neutral "Access 40% or more". */
export function LabelChip({ label }: { label: DssLabel | null }) {
  const { t } = useLanguage()
  const key: DssLabelKey = label ?? 'none'
  return (
    <span data-label={key} className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold ${CHIP_CLASSES[key]}`}>
      {labelText(key, t)}
    </span>
  )
}

/** The shared ⓘ tooltip with DSS text (already filled with the year's values). */
export function DssInfo({ name, answers, decides }: { name: string; answers: string; decides: string }) {
  const { t } = useLanguage()
  return (
    <InfoTooltip
      answers={answers}
      decides={decides}
      buttonLabel={t.info.buttonLabel.replace('{name}', name)}
      answersLabel={t.info.answersLabel}
      decidesLabel={t.info.decidesLabel}
    />
  )
}
