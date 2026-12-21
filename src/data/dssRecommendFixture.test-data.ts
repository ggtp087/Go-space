import type { RecommendationsResponse, RecommendedSite } from './dssRecommend'

// Made-up codes and figures, shaped like /api/dss/recommendations.
const site = (rank: number, code: string, label: RecommendedSite['subdistrict']['label'], gained: number, inSubdistrict: number, access: [number, number], bangkok: [number, number]): RecommendedSite => ({
  rank,
  subdistrict: {
    code,
    name_en: `Sub-district ${code}`,
    name_th: `แขวง ${code}`,
    district_code: code.slice(0, 4),
    district_name_en: `District ${code.slice(0, 4)}`,
    district_name_th: `เขต ${code.slice(0, 4)}`,
    access_pct: access[0],
    share_ops_pct: 1,
    label,
  },
  point: [100.55, 13.75],
  snap_m: 20,
  people_gained: gained,
  people_gained_subdistrict: inSubdistrict,
  subdistrict_access_before: access[0],
  subdistrict_access_after: access[1],
  bangkok_access_before: bangkok[0],
  bangkok_access_after: bangkok[1],
  share_before: 1.234,
  share_after: 1.2456,
})

export const CITY_FIXTURE: RecommendationsResponse = {
  year: 2025,
  scope: 'citywide',
  subdistrict: null,
  critical_cells: 120,
  assumed_area_sqm: 1110.2,
  method: 'test',
  criteria: { low_access_below_pct: 40, median_share_ops_pct: 1.5 },
  bangkok_access_pct: 31.36,
  sites: [site(1, '990101', null, 7648.4, 7546.2, [49.31, 63.24], [31.361, 31.504]), site(2, '990202', 'few_ops', 3000, 3000, [12.04, 15.0], [31.504, 31.56])],
  service_areas: { type: 'FeatureCollection', features: [] },
}

export const SUBDISTRICT_FIXTURE: RecommendationsResponse = {
  ...CITY_FIXTURE,
  scope: 'subdistrict',
  subdistrict: { code: '990202', name_en: 'Sub-district 990202', name_th: 'แขวง 990202' },
  sites: [site(1, '990202', 'few_ops', 3000, 3000, [12.04, 15.0], [31.361, 31.417])],
}
