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

/**
 * "Worse" / "Better" for a change in people without access: more people
 * without access is worse, fewer is better, no change has no verdict.
 */
function peopleChangeVerdict(change: number): 'worse' | 'better' | null {
  return change > 0 ? 'worse' : change < 0 ? 'better' : null
}

/**
 * The verdict as a small neutral text badge next to a change in people
 * without access. The number itself stays in the neutral text colour: a red
 * "+638" would read as a negative value, so the direction is said in words.
 * variant "report": plain CSS for the PDF (report.css .report-verdict).
 */
export function ChangeVerdict({ change, variant = 'app' }: { change: number; variant?: 'app' | 'report' }) {
  const { t } = useLanguage()
  const verdict = peopleChangeVerdict(change)
  if (!verdict) return null
  const text = verdict === 'worse' ? t.dss.verdictWorse : t.dss.verdictBetter
  return (
    <span
      data-verdict={verdict}
      className={
        variant === 'report'
          ? 'report-verdict'
          : 'ml-1.5 inline-flex whitespace-nowrap rounded-full border border-line bg-bg px-2 py-px align-[1px] text-[10.5px] font-semibold text-slate'
      }
    >
      {text}
    </span>
  )
}

/** The one-line definition of "people without access", muted, where the term first appears on a DSS page. */
export function PeopleWithoutAccessDefinition({ className = '' }: { className?: string }) {
  const { t } = useLanguage()
  return (
    <p data-definition="people-without-access" className={`text-[11.5px] text-mist ${className}`}>
      {t.dss.definitionPeopleWithout}
    </p>
  )
}
