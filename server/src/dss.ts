// DSS function 1 — priority ranking with a rule-based cause label.
// Researcher-defined criteria (not an official standard):
//   low access = access_pct < 40 (the two lowest classes of the 20% scale)
//   low share  = share_ops_pct < the median share of the 180 sub-districts
//                in the same year (percentile_cont(0.5), computed in SQL)
//   low access AND low share      -> 'few_ops'        ("Few OPS")
//   low access AND NOT low share  -> 'hard_to_reach'  ("OPS present, hard to reach")
//   NOT low access                -> null             (no cause label)
// A value exactly at a threshold is NOT low (strictly below only).

export const LOW_ACCESS_BELOW_PCT = 40

export const PRIORITY_LABELS = ['few_ops', 'hard_to_reach'] as const
export type PriorityLabel = (typeof PRIORITY_LABELS)[number]

export function priorityLabel(accessPct: number, shareOpsPct: number, medianShareOpsPct: number): PriorityLabel | null {
  if (!(accessPct < LOW_ACCESS_BELOW_PCT)) return null
  return shareOpsPct < medianShareOpsPct ? 'few_ops' : 'hard_to_reach'
}
