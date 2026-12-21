import type { Strings } from '../../i18n/strings'
import { causeReason, type AccessChange } from '../../data/dssChange'
import { formatCount } from '../../data/opsCounts'
import { formatPct, formatPctChange, PCT_DECIMALS } from '../../lib/format'

/** "People without access rose by 1,757 (84,029 → 85,786): population grew while …; access stayed at 7.2%." */
export function causeSentence(c: AccessChange, t: Strings): string {
  const { reason, reachedByNewOps } = causeReason(c)
  const reasonText = (reason === 'no_ops' ? t.dss.alReasonNoOps : reason === 'outpaced' ? t.dss.alReasonOutpaced : t.dss.alReasonShift).replace(
    '{count}',
    formatCount(reachedByNewOps),
  )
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
