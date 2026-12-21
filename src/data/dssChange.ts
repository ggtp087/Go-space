import { apiGet } from './api/client'
import { createResourceCache, useResource, type ResourceState } from './resource'
import type { Language } from '../i18n/LanguageContext'
import { roundPct } from '../lib/format'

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
}

type ChangeMeta = { year: number; previous_year: number | null; threshold_people: number; unknown_opening_year_note: boolean }

export type AlertsResponse = ChangeMeta & { alerts: AccessChange[] }
export type ChangeResponse = ChangeMeta & { change: AccessChange | null }

const alertsCache = createResourceCache((year) => apiGet<AlertsResponse>('dss/alerts', { year }))
const changeCache = createResourceCache((key) => {
  const [year, subdistrict] = key.split(':')
  return apiGet<ChangeResponse>('dss/change', { year, subdistrict })
})

export function useDssAlerts(year: number): ResourceState<AlertsResponse> & { retry: () => void } {
  const state = useResource(alertsCache, String(year))
  return { ...state, retry: () => alertsCache.ensure(String(year)) }
}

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
 * The split as displayed: the total and the OPS part are rounded (points to
 * 1 decimal, people to whole people), and the population part is the
 * displayed total minus the displayed OPS part, so the parts shown always
 * add up to the total shown. The total is the raw change rounded (not the
 * difference of the two rounded access values), so a population effect of
 * about 0 never shows as ±0.1 because of rounding.
 */
export function displaySplit(c: AccessChange) {
  const totalPoints = round1(c.access_now - c.access_prev)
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

export type CauseReason = 'no_ops' | 'outpaced' | 'shift'

/** Why people without access rose: population grew with no new space reaching it, grew faster than new spaces, or moved. */
export function causeReason(c: AccessChange): { reason: CauseReason; reachedByNewOps: number } {
  const reachedByNewOps = Math.max(0, -Math.round(c.effect_ops_people))
  const grew = Math.round(c.total_population_now) > Math.round(c.total_population_prev)
  if (!grew) return { reason: 'shift', reachedByNewOps }
  return { reason: reachedByNewOps > 0 ? 'outpaced' : 'no_ops', reachedByNewOps }
}
