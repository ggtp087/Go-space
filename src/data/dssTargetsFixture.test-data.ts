import type { TargetMeasures, TargetsResponse, TargetSubdistrictRow } from './dssTargets'

// Made-up codes and figures, shaped like /api/dss/targets.
const measures = (total: number, withAccess: number, near: number, opsArea: number, target = 100): TargetMeasures => ({
  total_population: total,
  population_with_access: withAccess,
  access_pct: (withAccess / total) * 100,
  target_pct: target,
  gap_pct_points: Math.max(0, target - (withAccess / total) * 100),
  people_needed: Math.max(0, (target / 100) * total - withAccess),
  access_800m_people: withAccess + near,
  access_800m_pct: ((withAccess + near) / total) * 100,
  ops_area_sqm: opsArea,
  ops_sqm_per_person: opsArea / total,
})

const row = (code: string, district: string, m: TargetMeasures, label: TargetSubdistrictRow['label']): TargetSubdistrictRow => ({
  ...m,
  subdistrict_code: code,
  subdistrict_name_en: `Sub-district ${code}`,
  subdistrict_name_th: `แขวง ${code}`,
  district_code: district,
  district_name_en: `District ${district}`,
  district_name_th: `เขต ${district}`,
  label,
})

export const TARGETS_BANGKOK_FIXTURE: TargetsResponse = {
  year: 2025,
  area: { code: 'bangkok', level: 'bangkok', name_en: 'Bangkok', name_th: 'กรุงเทพมหานคร' },
  target_pct: 100,
  green_target_sqm_per_person: 10,
  walk_m: 800,
  criteria: { low_access_below_pct: 40, median_share_ops_pct: 1 },
  totals: measures(30000, 9000, 4000, 70000),
  path: { available: false, reason: 'level' },
  subdistricts: [
    row('990101', '9901', measures(10000, 1000, 2000, 5000), 'few_ops'),
    row('990102', '9901', measures(15000, 6000, 1500, 60000), 'hard_to_reach'),
    row('990201', '9902', measures(5000, 2000, 500, 5000), null),
  ],
}

export const TARGETS_SUBDISTRICT_FIXTURE: TargetsResponse = {
  ...TARGETS_BANGKOK_FIXTURE,
  area: { code: '990102', level: 'subdistrict', name_en: 'Sub-district 990102', name_th: 'แขวง 990102' },
  totals: measures(15000, 6000, 1500, 60000),
  path: {
    available: true,
    label: 'hard_to_reach',
    sites: [
      { rank: 1, people_gained: 600, subdistrict_access_after: 44 },
      { rank: 2, people_gained: 300, subdistrict_access_after: 46 },
    ],
    sites_needed: null,
    reached: false,
    reached_access_pct: 46,
    sites_available: 2,
  },
  subdistricts: [],
}
