import { apiGet } from './api/client'
import { createResourceCache, useResource, type ResourceState } from './resource'
import type { Language } from '../i18n/LanguageContext'

// DSS function 1 — GET /api/dss/priority (signed in). The labels are decided
// on the server (server/src/dss.ts); the web only shows them.

export type DssLabel = 'few_ops' | 'hard_to_reach'
export type DssLabelKey = DssLabel | 'none'

export type DssPriorityRow = {
  rank: number
  rank_by_access_pct: number
  subdistrict_code: string
  subdistrict_name_en: string
  subdistrict_name_th: string
  district_code: string
  district_name_en: string
  district_name_th: string
  people_without_access: number
  total_population: number
  access_pct: number
  share_ops_pct: number
  label: DssLabel | null
}

export type DssPriorityResponse = {
  year: number
  district: string | null
  criteria: { low_access_below_pct: number; median_share_ops_pct: number }
  bangkok: {
    subdistrict_count: number
    total_population: number
    population_with_access: number
    people_without_access: number
    access_pct: number
    share_ops_pct: number
  }
  labels: Record<DssLabelKey, { subdistricts: number; people_without_access: number }>
  rows: DssPriorityRow[]
}

export const DSS_LABEL_KEYS: readonly DssLabelKey[] = ['few_ops', 'hard_to_reach', 'none']

/** One request per year (all of Bangkok); the page filters by district and label itself. */
const priorityCache = createResourceCache((year) => apiGet<DssPriorityResponse>('dss/priority', { year }))

export function useDssPriority(year: number): ResourceState<DssPriorityResponse> & { retry: () => void } {
  const state = useResource(priorityCache, String(year))
  return { ...state, retry: () => priorityCache.ensure(String(year)) }
}

export function subdistrictName(row: DssPriorityRow, language: Language): string {
  return language === 'th' ? row.subdistrict_name_th : row.subdistrict_name_en
}

export function districtName(row: DssPriorityRow, language: Language): string {
  return language === 'th' ? row.district_name_th : row.district_name_en
}
