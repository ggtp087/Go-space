import { formatAreaAuto } from '../i18n/formatArea'
import type { Language } from '../i18n/LanguageContext'
import type { Strings } from '../i18n/strings'
import { formatPct, PCT_DECIMALS } from '../lib/format'
import type { EquationInputs } from './equationInputs'
import { formatCount } from './opsCounts'

// The eight SDG 11.7.1 figures the Dashboard tiles and the Comparison key
// metrics both show — one definition of their order, grouping, labels and
// formatting, so the two pages can never drift apart:
//   Eq. 2.1 - Area:       total area | OPS area | share of OPS | number of OPS
//   Eq. 2.4 - Population: total population | with access | without access | access %
// Values come from getEquationInputs (district/Bangkok = SUM of raw values,
// percentages recomputed by the server).

export type KpiId = 'totalArea' | 'opsArea' | 'opsShare' | 'spaces' | 'totalPopulation' | 'covered' | 'notCovered' | 'accessibility'

export type KpiGroupId = 'area' | 'population'

export const KPI_GROUPS: readonly { id: KpiGroupId; kpis: readonly KpiId[] }[] = [
  { id: 'area', kpis: ['totalArea', 'opsArea', 'opsShare', 'spaces'] },
  { id: 'population', kpis: ['totalPopulation', 'covered', 'notCovered', 'accessibility'] },
]

/** The raw number behind a figure (m², people, OPS, or percent). */
export function kpiValue(inputs: EquationInputs, id: KpiId): number {
  switch (id) {
    case 'totalArea':
      return inputs.totalAreaSqm
    case 'opsArea':
      return inputs.opsAreaSqm
    case 'opsShare':
      return inputs.sharePct
    case 'spaces':
      return inputs.opsCount
    case 'totalPopulation':
      return inputs.totalPopulation
    case 'covered':
      return inputs.withAccess
    case 'notCovered':
      return inputs.withoutAccess
    case 'accessibility':
      return inputs.accessPct
  }
}

/**
 * A figure as shown: areas in km² with 2 decimals (m² below 0.01 km²),
 * share of OPS with 2 decimals, access % with 1, people and OPS as whole
 * numbers with thousands separators.
 */
export function formatKpiValue(inputs: EquationInputs, id: KpiId, language: Language): string {
  const value = kpiValue(inputs, id)
  switch (id) {
    case 'totalArea':
    case 'opsArea':
      return formatAreaAuto(value, language)
    case 'opsShare':
      return formatPct(value, PCT_DECIMALS.share_ops_pct)
    case 'accessibility':
      return formatPct(value, PCT_DECIMALS.access_pct)
    case 'spaces':
    case 'totalPopulation':
    case 'covered':
    case 'notCovered':
      return formatCount(value)
  }
}

export function kpiHeading(id: KpiId, t: Strings): string {
  const k = t.dashboard.kpi
  const headings: Record<KpiId, string> = {
    totalArea: k.tileTotalArea,
    opsArea: k.tileOpsArea,
    opsShare: k.tileOpsShare,
    spaces: k.tileOpsCount,
    totalPopulation: k.tileTotalPopulation,
    covered: k.tileWithAccess,
    notCovered: k.tileWithoutAccess,
    accessibility: k.tileAccessPct,
  }
  return headings[id]
}

export function kpiGroupLabel(id: KpiGroupId, t: Strings): string {
  return id === 'area' ? t.dashboard.kpi.areaRowLabel : t.dashboard.kpi.populationRowLabel
}

/** Amber for the "without access" figure (the gap), green for the rest — as on the Dashboard tiles. */
export function kpiTone(id: KpiId): 'green' | 'amber' {
  return id === 'notCovered' ? 'amber' : 'green'
}
