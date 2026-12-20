import type { Strings } from '../../i18n/strings'
import type { DssLabel, DssLabelKey } from '../../data/dss'

export function labelText(label: DssLabelKey, t: Strings): string {
  return label === 'few_ops' ? t.dss.labelFewOps : label === 'hard_to_reach' ? t.dss.labelHardToReach : t.dss.labelNone
}

export function adviceText(label: DssLabel | null, t: Strings): string {
  return label === 'few_ops' ? t.dss.adviceFewOps : label === 'hard_to_reach' ? t.dss.adviceHardToReach : t.dss.adviceNone
}
