import { PCT_DECIMALS, roundPct } from '../lib/format'
import { totalOpsCount, type RolledUpResult } from './results'

// The inputs and results of the two SDG 11.7.1 equations for one area and
// year, as the Dashboard shows them:
//   Eq. 2.4  access % = population with access / total population × 100
//   Eq. 2.1  share of OPS = OPS area / total area × 100
// District and Bangkok rows are the server's SUMs of raw sub-district values,
// so the inputs add up across levels the same way the results do.

export type EquationInputs = {
  /** People, rounded to whole persons for display. */
  totalPopulation: number
  withAccess: number
  /** total − with access, from the rounded figures, so the three tiles always add up. */
  withoutAccess: number
  accessPct: number
  totalAreaSqm: number
  opsAreaSqm: number
  sharePct: number
  opsCount: number
}

export function getEquationInputs(row: RolledUpResult): EquationInputs {
  const totalPopulation = Math.round(row.total_population)
  const withAccess = Math.round(row.population_with_access)
  return {
    totalPopulation,
    withAccess,
    withoutAccess: totalPopulation - withAccess,
    accessPct: row.access_pct,
    totalAreaSqm: row.total_area_sqm,
    opsAreaSqm: row.ops_area_sqm,
    sharePct: row.share_ops_pct,
    opsCount: totalOpsCount(row.ops_count),
  }
}

/**
 * Consistency of the figures, at their shown precision. Returns one message
 * per failed check (empty = consistent):
 * - with access + without access = total population (the whole persons shown);
 * - OPS area / total area × 100 = share of OPS (2 decimals);
 * - population with access / total population × 100 = access % (1 decimal),
 *   on the raw values: populations are fractional (WorldPop-adjusted), so
 *   dividing the rounded whole-person figures can differ by 0.1 in small areas.
 */
export function checkEquationInputs(row: RolledUpResult): string[] {
  const inputs = getEquationInputs(row)
  const problems: string[] = []
  if (inputs.withAccess + inputs.withoutAccess !== inputs.totalPopulation) {
    problems.push(`with ${inputs.withAccess} + without ${inputs.withoutAccess} ≠ total ${inputs.totalPopulation}`)
  }
  if (inputs.totalAreaSqm > 0) {
    const share = roundPct((inputs.opsAreaSqm / inputs.totalAreaSqm) * 100, PCT_DECIMALS.share_ops_pct)
    const shown = roundPct(inputs.sharePct, PCT_DECIMALS.share_ops_pct)
    if (share !== shown) problems.push(`OPS area / total area = ${share}% ≠ share ${shown}%`)
  }
  if (row.total_population > 0) {
    const access = roundPct((row.population_with_access / row.total_population) * 100, PCT_DECIMALS.access_pct)
    const shown = roundPct(inputs.accessPct, PCT_DECIMALS.access_pct)
    if (access !== shown) problems.push(`with / total = ${access}% ≠ access ${shown}%`)
  }
  return problems
}
