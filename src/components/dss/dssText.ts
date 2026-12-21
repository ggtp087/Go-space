import type { Strings } from '../../i18n/strings'
import type { DssLabel, DssLabelKey } from '../../data/dss'
import type { TargetPath } from '../../data/dssTargets'
import { formatPct, PCT_DECIMALS } from '../../lib/format'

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

/** An access target as a percentage: "50%", "62.5%". */
export function formatTarget(value: number): string {
  return formatPct(value, Number.isInteger(value) ? 0 : 1)
}

type AvailablePath = Extract<TargetPath, { available: true }>

/** The path-to-target sentence: already there, no sites, reached with N sites, or N sites are not enough. */
export function targetPathSummary(path: AvailablePath, targetPct: number, t: Strings): string {
  const pct = formatPct(path.reached_access_pct, PCT_DECIMALS.access_pct)
  if (path.sites_needed === 0) return t.dss.tgPathAlready
  if (path.sites_available === 0) return t.dss.tgPathNoSites
  if (path.reached)
    return (path.sites_needed === 1 ? t.dss.tgPathReachedOne : t.dss.tgPathReachedMany)
      .replace('{count}', String(path.sites_needed))
      .replace('{pct}', pct)
      .replace('{target}', formatTarget(targetPct))
  return (path.sites_available === 1 ? t.dss.tgPathShortOne : t.dss.tgPathShortMany).replace('{count}', String(path.sites_available)).replace('{pct}', pct)
}

/** The sites the path shows: up to the one that reaches the target, or all of them when they are not enough. */
export function targetPathSteps(path: AvailablePath) {
  return path.sites_needed === 0 ? [] : path.reached ? path.sites.slice(0, path.sites_needed ?? 0) : path.sites
}
