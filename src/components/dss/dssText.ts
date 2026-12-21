import type { Strings } from '../../i18n/strings'
import type { DssLabel, DssLabelKey } from '../../data/dss'

export function labelText(label: DssLabelKey, t: Strings): string {
  return label === 'few_ops' ? t.dss.labelFewOps : label === 'hard_to_reach' ? t.dss.labelHardToReach : t.dss.labelNone
}

export function adviceText(label: DssLabel | null, t: Strings): string {
  return label === 'few_ops' ? t.dss.adviceFewOps : label === 'hard_to_reach' ? t.dss.adviceHardToReach : t.dss.adviceNone
}

export function gapClassLabel(gapClass: 1 | 2 | 3 | 4 | 5, t: Strings): string {
  return [t.dss.gapClass1, t.dss.gapClass2, t.dss.gapClass3, t.dss.gapClass4, t.dss.gapClass5][gapClass - 1]
}

/** The critical threshold (people per cell, a P75) with one decimal. */
export function formatP75(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

/** m² per person with two decimals (Bangkok is about 2.34). */
export function formatSqmPerPerson(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
