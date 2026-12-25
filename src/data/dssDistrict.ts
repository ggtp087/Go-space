import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { apiGet } from './api/client'
import { createResourceCache, useResource, type ResourceState } from './resource'
import type { DssLabel, DssLabelKey } from './dss'
import type { GapClass, GapClassSummary } from './dssGap'
import type { Language } from '../i18n/LanguageContext'

// The DSS functions at district level (50 districts), signed in. Figures are
// sums of the district's sub-districts, then divided (server/src/dssDistrict.ts).

export type DssLevel = 'subdistrict' | 'district'

/** The level switch of the DSS tabs, kept in the URL (?level=district) so a district view can be linked; default sub-district. */
export function useDssLevel(): [DssLevel, (level: DssLevel) => void] {
  const [params, setParams] = useSearchParams()
  const level: DssLevel = params.get('level') === 'district' ? 'district' : 'subdistrict'
  const setLevel = useCallback(
    (next: DssLevel) =>
      setParams(
        (current) => {
          const updated = new URLSearchParams(current)
          if (next === 'district') updated.set('level', 'district')
          else updated.delete('level')
          return updated
        },
        { replace: true },
      ),
    [setParams],
  )
  return [level, setLevel]
}

export type DistrictPriorityRow = {
  rank: number
  rank_by_access_pct: number
  district_code: string
  district_name_en: string
  district_name_th: string
  people_without_access: number
  total_population: number
  access_pct: number
  share_ops_pct: number
  label: DssLabel | null
  subdistrict_count: number
  /** How many of its sub-districts carry each sub-district label. */
  subdistrict_labels: Record<DssLabelKey, number>
}

export type DistrictPriorityResponse = {
  year: number
  level: 'district'
  criteria: { low_access_below_pct: number; median_share_ops_pct: number }
  bangkok: { subdistrict_count: number; total_population: number; population_with_access: number; people_without_access: number; access_pct: number; share_ops_pct: number }
  labels: Record<DssLabelKey, { districts: number; people_without_access: number }>
  rows: DistrictPriorityRow[]
}

export type DistrictGapShapeProperties = { class: GapClass; critical: boolean; cells: number; population: number }

export type DistrictGapGridResponse = {
  year: number
  level: 'district'
  district: { code: string; name_en: string; name_th: string; total_population: number; people_without_access: number }
  threshold: { p75_population: number }
  classes: GapClassSummary[]
  people_outside: number
  critical_population: number
  service_area: Polygon | MultiPolygon | null
  /** Cells dissolved by distance class and critical flag. */
  shapes: FeatureCollection<Polygon | MultiPolygon, DistrictGapShapeProperties>
}

export type DistrictSite = {
  rank: number
  subdistrict: { code: string; name_en: string; name_th: string; label: DssLabel | null }
  point: [number, number]
  snap_m: number
  /** Everyone the site reaches. */
  people_gained: number
  /** Of which in the district: the list's objective. */
  people_gained_district: number
  district_access_before: number
  district_access_after: number
  bangkok_access_before: number
  bangkok_access_after: number
  share_before: number
  share_after: number
}

export type DistrictRecommendationsResponse = {
  year: number
  scope: 'district'
  district: { code: string; name_en: string; name_th: string; access_pct: number; share_ops_pct: number; label: DssLabel | null }
  critical_cells: number
  assumed_area_sqm: number
  method: string
  criteria: { low_access_below_pct: number; median_share_ops_pct: number }
  sites: DistrictSite[]
  service_areas: FeatureCollection<Polygon | MultiPolygon, { rank: number }>
}

const priorityCache = createResourceCache((year) => apiGet<DistrictPriorityResponse>('dss/priority', { year, level: 'district' }))
const gapCache = createResourceCache((key) => {
  const [year, district] = key.split(':')
  return apiGet<DistrictGapGridResponse>('dss/gap-grid', { year, district })
})
const recommendCache = createResourceCache((district) => apiGet<DistrictRecommendationsResponse>('dss/recommendations', { scope: 'district', district }))

export function useDistrictPriority(year: number, enabled = true): ResourceState<DistrictPriorityResponse> & { retry: () => void } {
  const state = useResource(priorityCache, enabled ? String(year) : null)
  return { ...state, retry: () => priorityCache.ensure(String(year)) }
}

export function useDistrictGapGrid(year: number, code: string): ResourceState<DistrictGapGridResponse> & { retry: () => void } {
  const key = `${year}:${code}`
  const state = useResource(gapCache, key)
  return { ...state, retry: () => gapCache.ensure(key) }
}

export function useDistrictRecommendations(code: string, enabled = true): ResourceState<DistrictRecommendationsResponse> & { retry: () => void } {
  const state = useResource(recommendCache, enabled ? code : null)
  return { ...state, retry: () => recommendCache.ensure(code) }
}

export function districtRowName(row: { district_name_en: string; district_name_th: string }, language: Language): string {
  return language === 'th' ? row.district_name_th : row.district_name_en
}
