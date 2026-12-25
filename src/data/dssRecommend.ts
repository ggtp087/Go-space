import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { apiGet } from './api/client'
import { createResourceCache, useResource, type ResourceState } from './resource'
import type { DssLabel } from './dss'
import type { Language } from '../i18n/LanguageContext'

// DSS function 3 — GET /api/dss/recommendations (signed in), pre-computed by
// precompute/dss/recommend.py for 2025 only. The web only draws the result.

export type RecommendScope = 'citywide' | 'subdistrict'

export type RecommendedSite = {
  rank: number
  subdistrict: {
    code: string
    name_en: string
    name_th: string
    district_code: string
    district_name_en: string
    district_name_th: string
    access_pct: number
    share_ops_pct: number
    /** The site's sub-district's function 1 label (today's figures). */
    label: DssLabel | null
  }
  /** The snapped road node, [lon, lat]. */
  point: [number, number]
  snap_m: number
  people_gained: number
  people_gained_subdistrict: number
  subdistrict_access_before: number
  subdistrict_access_after: number
  bangkok_access_before: number
  bangkok_access_after: number
  share_before: number
  share_after: number
}

export type RecommendationsResponse = {
  year: number
  scope: RecommendScope
  subdistrict: { code: string; name_en: string; name_th: string } | null
  /** Critical cells in the scope (0: no site can be recommended). */
  critical_cells: number
  assumed_area_sqm: number
  method: string
  criteria: { low_access_below_pct: number; median_share_ops_pct: number }
  bangkok_access_pct: number
  sites: RecommendedSite[]
  service_areas: FeatureCollection<Polygon | MultiPolygon, { rank: number }>
}

/** The only year with recommendations (= server RECOMMEND_YEAR). */
export const RECOMMEND_YEAR = 2025

const recommendCache = createResourceCache((key) =>
  key === 'citywide'
    ? apiGet<RecommendationsResponse>('dss/recommendations', { scope: 'citywide' })
    : apiGet<RecommendationsResponse>('dss/recommendations', { scope: 'subdistrict', subdistrict: key.slice('subdistrict:'.length) }),
)

/** Citywide top 20 (no code) or one sub-district's top 5; enabled = false requests nothing (stays idle). */
export function useRecommendations(subdistrictCode?: string, enabled = true): ResourceState<RecommendationsResponse> & { retry: () => void } {
  const key = subdistrictCode ? `subdistrict:${subdistrictCode}` : 'citywide'
  const state = useResource(recommendCache, enabled ? key : null)
  return { ...state, retry: () => recommendCache.ensure(key) }
}

export function siteSubdistrictName(site: { subdistrict: { name_en: string; name_th: string } }, language: Language): string {
  return language === 'th' ? site.subdistrict.name_th : site.subdistrict.name_en
}

export function siteDistrictName(site: RecommendedSite, language: Language): string {
  return language === 'th' ? site.subdistrict.district_name_th : site.subdistrict.district_name_en
}
