import { apiGet } from './api/client'
import { createResourceCache, useResource, type ResourceState } from './resource'
import type { Language } from '../i18n/LanguageContext'
import { PCT_DECIMALS, roundPct, shownPctChange } from '../lib/format'

// DSS function 5 — GET /api/dss/alerts and /api/dss/change (signed in),
// pre-computed by precompute/dss/access_change.py. The alert rule is decided
// on the server; the web only shows it.

export type AccessChange = {
  subdistrict_code: string
  subdistrict_name_en: string
  subdistrict_name_th: string
  district_code: string
  district_name_en: string
  district_name_th: string
  total_population_prev: number
  total_population_now: number
  people_without_prev: number
  people_without_counterfactual: number
  people_without_now: number
  access_prev: number
  access_counterfactual: number
  access_now: number
  effect_ops: number
  effect_population: number
  effect_ops_people: number
  effect_population_people: number
  /** Whole people now minus whole people before. */
  rise: number
  alert: boolean
  /** 'district': a district's summed change (its code and name are in the sub-district fields too). */
  level?: 'subdistrict' | 'district'
}

type ChangeMeta = { year: number; level?: 'subdistrict' | 'district'; previous_year: number | null; threshold_people: number; unknown_opening_year_note: boolean }

export type AlertsResponse = ChangeMeta & { alerts: AccessChange[] }
export type ChangeResponse = ChangeMeta & { change: AccessChange | null }

const alertsCache = createResourceCache((key) => {
  const [year, level] = key.split(':')
  return apiGet<AlertsResponse>('dss/alerts', level === 'district' ? { year, level } : { year })
})
const changeCache = createResourceCache((key) => {
  const [year, code] = key.split(':')
  // A 4-digit code is a district, a 6-digit code a sub-district.
  return apiGet<ChangeResponse>('dss/change', code.length === 4 ? { year, district: code } : { year, subdistrict: code })
})

/** The year's alerts: sub-districts (rise >= 500) or districts (rise >= 1,000). */
export function useDssAlerts(year: number, level: 'subdistrict' | 'district' = 'subdistrict'): ResourceState<AlertsResponse> & { retry: () => void } {
  const key = `${year}:${level}`
  const state = useResource(alertsCache, key)
  return { ...state, retry: () => alertsCache.ensure(key) }
}

/** One sub-district's (6-digit code) or district's (4-digit code) change from the previous year. */
export function useDssChange(year: number, code: string): ResourceState<ChangeResponse> & { retry: () => void } {
  const key = `${year}:${code}`
  const state = useResource(changeCache, code ? key : null)
  return { ...state, retry: () => changeCache.ensure(key) }
}

export function changeSubdistrictName(row: AccessChange, language: Language): string {
  return language === 'th' ? row.subdistrict_name_th : row.subdistrict_name_en
}

export function changeDistrictName(row: AccessChange, language: Language): string {
  return language === 'th' ? row.district_name_th : row.district_name_en
}

/** One decimal, without -0. */
function round1(value: number): number {
  const r = roundPct(value, 1)
  return Object.is(r, -0) ? 0 : r
}

/**
 * The split as displayed. The points total is the difference of the two
 * displayed access values (project rule: differences use displayed values),
 * so it always matches the "Access a% → b%" line; people likewise use the
 * displayed (whole) people without access. The OPS part is the raw effect
 * rounded, and the population part is the displayed total minus the
 * displayed OPS part, so the parts shown always add up to the total shown.
 */
export function displaySplit(c: AccessChange) {
  const totalPoints = shownPctChange(c.access_now, c.access_prev, PCT_DECIMALS.access_pct)
  const opsPoints = round1(c.effect_ops)
  const totalPeople = Math.round(c.people_without_now) - Math.round(c.people_without_prev)
  const opsPeople = Math.round(c.effect_ops_people) || 0
  return {
    totalPoints,
    opsPoints,
    populationPoints: round1(totalPoints - opsPoints),
    totalPeople,
    opsPeople,
    populationPeople: totalPeople - opsPeople,
  }
}

/**
 * Which cause sentence an alert gets, from the displayed people split:
 * - 'no_ops': no OPS effect (0 people) and the population grew;
 * - 'reached_but_outgrown': new OPS reached some people (OPS part < 0), but
 *   the population outside service areas grew by more;
 * - 'ops_lost': OPS within reach shrank (OPS part > 0; not in the 2017-2025 data);
 * - 'shift': no OPS effect and no population growth, so people moved outside the service area.
 */
export type CauseReason = 'no_ops' | 'reached_but_outgrown' | 'ops_lost' | 'shift'

export function causeReason(c: AccessChange): { reason: CauseReason; reachedByNewOps: number; lostByOps: number; populationOutsideGrowth: number } {
  const { opsPeople, populationPeople } = displaySplit(c)
  const reachedByNewOps = Math.max(0, -opsPeople)
  const lostByOps = Math.max(0, opsPeople)
  const grew = Math.round(c.total_population_now) > Math.round(c.total_population_prev)
  const reason: CauseReason = reachedByNewOps > 0 ? 'reached_but_outgrown' : lostByOps > 0 ? 'ops_lost' : grew ? 'no_ops' : 'shift'
  return { reason, reachedByNewOps, lostByOps, populationOutsideGrowth: populationPeople }
}
