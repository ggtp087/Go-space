import { formatAreaAuto } from '../i18n/formatArea'
import { formatYear } from '../i18n/formatYear'
import type { Language } from '../i18n/LanguageContext'
import { pluralize } from '../i18n/plural'
import type { Strings } from '../i18n/strings'
import { shownPctChange } from '../lib/format'
import type { Year } from './years'

/** An area as formatAreaAuto shows it, back in m²: whole m² below 0.01 km², otherwise 0.01 km² (10,000 m²) steps. */
function shownAreaSqm(sqm: number): number {
  return Math.abs(sqm) < 10_000 ? Math.round(sqm) : Math.round(sqm / 10_000) * 10_000
}

export type KpiDeltaKind = 'pp' | 'people' | 'places' | 'area'

/**
 * A KPI's change from the previous year as the Dashboard tiles word it
 * ("▲ +0.10 km² from 2024", "No change"). The difference of the two values
 * as shown (each rounded to its display precision first), so it always
 * matches the figures: 31.3% → 31.4% reads +0.1, and 0.79% → 0.79% reads
 * "no change". Shared by the Dashboard and the PDF report.
 */
export function kpiDelta(
  kind: KpiDeltaKind,
  current: number,
  previous: number,
  previousYear: Year,
  t: Strings,
  language: Language,
  /** 'pp' only: display precision (PCT_DECIMALS). */
  decimals = 1,
): { arrow: '▲' | '▼' | '–'; text: string } {
  const delta =
    kind === 'pp'
      ? shownPctChange(current, previous, decimals)
      : kind === 'area'
        ? shownAreaSqm(current) - shownAreaSqm(previous)
        : Math.round(current) - Math.round(previous)
  if (delta === 0) return { arrow: '–', text: t.dashboard.trend.noChange }
  // Area: m², rounded above, shown like the tile (km², or m² below 0.01 km²).
  const absText = kind === 'pp' ? Math.abs(delta).toFixed(decimals) : kind === 'area' ? formatAreaAuto(Math.abs(delta), language) : Math.abs(delta).toLocaleString()
  const signedText = `${delta > 0 ? '+' : '−'}${absText}`
  const template =
    kind === 'pp'
      ? t.dashboard.kpi.deltaPercentagePoints
      : kind === 'area'
        ? t.dashboard.kpi.deltaArea
        : kind === 'people'
          ? pluralize(delta, t.dashboard.kpi.deltaPeopleSingular, t.dashboard.kpi.deltaPeople)
          : pluralize(delta, t.dashboard.kpi.deltaPlacesSingular, t.dashboard.kpi.deltaPlaces)
  return { arrow: delta > 0 ? '▲' : '▼', text: template.replace('{delta}', signedText).replace('{year}', formatYear(previousYear, language)) }
}
