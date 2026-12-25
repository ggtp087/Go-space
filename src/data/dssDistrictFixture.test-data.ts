import type { DistrictGapGridResponse, DistrictPriorityResponse, DistrictRecommendationsResponse } from './dssDistrict'
import type { AlertsResponse, ChangeResponse } from './dssChange'
import type { TargetMeasures, TargetsResponse } from './dssTargets'
import { DSS_FIXTURE } from './dssFixture.test-data'
import { TARGETS_BANGKOK_FIXTURE } from './dssTargetsFixture.test-data'

// District-level fixtures: real district codes (the bundled boundaries name
// them), made-up figures. Huai Khwang (1017) holds Sam Sen Nok (101704).

export const DISTRICT_PRIORITY_FIXTURE: DistrictPriorityResponse = {
  year: 2025,
  level: 'district',
  criteria: { low_access_below_pct: 40, median_share_ops_pct: 0.5905 },
  bangkok: DSS_FIXTURE.bangkok,
  labels: {
    few_ops: { districts: 18, people_without_access: 2_010_795 },
    hard_to_reach: { districts: 12, people_without_access: 1_092_140 },
    none: { districts: 20, people_without_access: 548_412 },
  },
  rows: [
    {
      rank: 1, rank_by_access_pct: 3, district_code: '1046', district_name_en: 'Khlong Sam Wa', district_name_th: 'คลองสามวา',
      people_without_access: 190_627, total_population: 214_437, access_pct: 11.1, share_ops_pct: 0.23, label: 'few_ops',
      subdistrict_count: 5, subdistrict_labels: { few_ops: 4, hard_to_reach: 1, none: 0 },
    },
    {
      rank: 25, rank_by_access_pct: 30, district_code: '1017', district_name_en: 'Huai Khwang', district_name_th: 'ห้วยขวาง',
      people_without_access: 66_654, total_population: 84_340, access_pct: 21.0, share_ops_pct: 0.4, label: 'hard_to_reach',
      subdistrict_count: 3, subdistrict_labels: { few_ops: 1, hard_to_reach: 1, none: 1 },
    },
    {
      rank: 40, rank_by_access_pct: 45, district_code: '1026', district_name_en: 'Din Daeng', district_name_th: 'ดินแดง',
      people_without_access: 53_109, total_population: 105_430, access_pct: 49.6, share_ops_pct: 2.34, label: null,
      subdistrict_count: 2, subdistrict_labels: { few_ops: 0, hard_to_reach: 0, none: 2 },
    },
  ],
}

const square = (lon: number, lat: number, d = 0.004) => ({
  type: 'Polygon' as const,
  coordinates: [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]],
})

export const DISTRICT_GAP_FIXTURE: DistrictGapGridResponse = {
  year: 2025,
  level: 'district',
  district: { code: '1017', name_en: 'Huai Khwang', name_th: 'ห้วยขวาง', total_population: 84_340, people_without_access: 66_654 },
  threshold: { p75_population: 33.5 },
  classes: [
    { class: 1, max_m: 600, cells: 100, population: 10_000, critical_cells: 0, critical_population: 0 },
    { class: 2, max_m: 800, cells: 120, population: 20_000, critical_cells: 0, critical_population: 0 },
    { class: 3, max_m: 1200, cells: 140, population: 30_000, critical_cells: 0, critical_population: 0 },
    { class: 4, max_m: 2000, cells: 30, population: 6_000, critical_cells: 20, critical_population: 5_000 },
    { class: 5, max_m: null, cells: 5, population: 654, critical_cells: 3, critical_population: 600 },
  ],
  people_outside: 66_654,
  critical_population: 5_600,
  service_area: null,
  shapes: {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: square(100.575, 13.77), properties: { class: 1, critical: false, cells: 100, population: 10_000 } },
      { type: 'Feature', geometry: square(100.58, 13.775), properties: { class: 4, critical: true, cells: 20, population: 5_000 } },
    ],
  },
}

export const DISTRICT_RECS_FIXTURE: DistrictRecommendationsResponse = {
  year: 2025,
  scope: 'district',
  district: { code: '1017', name_en: 'Huai Khwang', name_th: 'ห้วยขวาง', access_pct: 21.0, share_ops_pct: 0.4, label: 'hard_to_reach' },
  critical_cells: 23,
  assumed_area_sqm: 1110.2,
  method: 'recommend_district.py @ test',
  criteria: { low_access_below_pct: 40, median_share_ops_pct: 0.5905 },
  sites: [
    {
      rank: 1, subdistrict: { code: '101704', name_en: 'Sam Sen Nok', name_th: 'สามเสนนอก', label: 'few_ops' }, point: [100.577, 13.772], snap_m: 12,
      people_gained: 4_400, people_gained_district: 4_334, district_access_before: 21.0, district_access_after: 26.1,
      bangkok_access_before: 31.4, bangkok_access_after: 31.5, share_before: 0.4, share_after: 0.41,
    },
    {
      rank: 2, subdistrict: { code: '101702', name_en: 'Huai Khwang', name_th: 'ห้วยขวาง', label: null }, point: [100.581, 13.776], snap_m: 20,
      people_gained: 2_000, people_gained_district: 2_000, district_access_before: 26.1, district_access_after: 28.5,
      bangkok_access_before: 31.5, bangkok_access_after: 31.5, share_before: 0.41, share_after: 0.42,
    },
  ],
  service_areas: { type: 'FeatureCollection', features: [] },
}

const change = {
  level: 'district' as const,
  subdistrict_code: '1003', subdistrict_name_en: 'Nong Chok', subdistrict_name_th: 'หนองจอก',
  district_code: '1003', district_name_en: 'Nong Chok', district_name_th: 'หนองจอก',
  total_population_prev: 184_000, total_population_now: 187_000,
  people_without_prev: 153_216.8, people_without_counterfactual: 153_216.8, people_without_now: 155_658.4,
  access_prev: 16.73, access_counterfactual: 16.73, access_now: 16.76,
  effect_ops: 0, effect_population: 0.03, effect_ops_people: 0, effect_population_people: 2_441.6,
  rise: 2_441, alert: true,
}

export const DISTRICT_ALERTS_FIXTURE: AlertsResponse = { year: 2025, level: 'district', previous_year: 2024, threshold_people: 1000, unknown_opening_year_note: false, alerts: [change] }

export const DISTRICT_CHANGE_FIXTURE: ChangeResponse = {
  year: 2025,
  level: 'district',
  previous_year: 2024,
  threshold_people: 1000,
  unknown_opening_year_note: false,
  change: { ...change, subdistrict_code: '1017', subdistrict_name_en: 'Huai Khwang', subdistrict_name_th: 'ห้วยขวาง', district_code: '1017', rise: 300, alert: false },
}

const m = (total: number, withAccess: number): TargetMeasures => ({
  total_population: total, population_with_access: withAccess, access_pct: (withAccess / total) * 100, target_pct: 50,
  gap_pct_points: Math.max(0, 50 - (withAccess / total) * 100), people_needed: Math.max(0, 0.5 * total - withAccess),
  access_800m_people: withAccess, access_800m_pct: (withAccess / total) * 100, ops_area_sqm: 1000, ops_sqm_per_person: 1000 / total,
})

/** Bangkok with the district list: 4,000 + 6,000 needed in two districts (the third is above the target), Bangkok 6,000. */
export const TARGETS_BANGKOK_DISTRICTS_FIXTURE: TargetsResponse = {
  ...TARGETS_BANGKOK_FIXTURE,
  districts: [
    { ...m(20_000, 6_000), district_code: '1046', district_name_en: 'Khlong Sam Wa', district_name_th: 'คลองสามวา', label: 'few_ops' },
    { ...m(30_000, 9_000), district_code: '1017', district_name_en: 'Huai Khwang', district_name_th: 'ห้วยขวาง', label: 'hard_to_reach' },
    { ...m(10_000, 8_000), district_code: '1026', district_name_en: 'Din Daeng', district_name_th: 'ดินแดง', label: null },
  ],
  district_median_share_ops_pct: 0.5905,
}

export const TARGETS_DISTRICT_FIXTURE: TargetsResponse = {
  ...TARGETS_BANGKOK_FIXTURE,
  area: { code: '1017', level: 'district', name_en: 'Huai Khwang', name_th: 'ห้วยขวาง' },
  totals: m(84_340, 17_686),
  path: {
    available: true,
    label: 'hard_to_reach',
    sites: [
      { rank: 1, people_gained: 4_334, subdistrict_access_after: 26.1 },
      { rank: 2, people_gained: 2_000, subdistrict_access_after: 28.5 },
    ],
    sites_needed: null,
    reached: false,
    reached_access_pct: 28.5,
    sites_available: 2,
  },
  subdistricts: [],
}
