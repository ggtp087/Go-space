import type { Strings } from '../../i18n/strings'
import { causeReason, type AccessChange } from '../../data/dssChange'
import { formatCount } from '../../data/opsCounts'
import { formatPct, formatPctChange, PCT_DECIMALS } from '../../lib/format'

/**
 * "People without access increased by 1,757 (84,029 → 85,786): {reason}; access stayed at 7.2%."
 * The reason is one of four variants (causeReason in data/dssChange.ts).
 */
export function causeSentence(c: AccessChange, t: Strings): string {
  const { reason, reachedByNewOps, lostByOps, populationOutsideGrowth } = causeReason(c)
  const reasonText = {
    no_ops: t.dss.alReasonNoOps,
    reached_but_outgrown: t.dss.alReasonReached.replace('{reached}', formatCount(reachedByNewOps)).replace('{grew}', formatCount(populationOutsideGrowth)),
    ops_lost: t.dss.alReasonOpsLost.replace('{count}', formatCount(lostByOps)),
    shift: t.dss.alReasonShift,
  }[reason]
  const from = formatPct(c.access_prev, PCT_DECIMALS.access_pct)
  const to = formatPct(c.access_now, PCT_DECIMALS.access_pct)
  const accessText = from === to ? t.dss.alAccessSame.replace('{pct}', to) : t.dss.alAccessChanged.replace('{from}', from).replace('{to}', to)
  return t.dss.alCause
    .replace('{rise}', formatCount(c.rise))
    .replace('{prev}', formatCount(Math.round(c.people_without_prev)))
    .replace('{now}', formatCount(Math.round(c.people_without_now)))
    .replace('{reason}', reasonText)
    .replace('{access}', accessText)
}

/** A signed change in points with 1 decimal: "+4.7", "−0.1", "0.0". */
export function formatPoints(value: number): string {
  return formatPctChange(value, 1)
}

/** A signed whole number of people: "+1,757", "−240", "0". */
export function formatSignedPeople(value: number): string {
  if (value === 0) return '0'
  return `${value > 0 ? '+' : '−'}${formatCount(Math.abs(value))}`
}
