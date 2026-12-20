import type { DssPriorityResponse, DssPriorityRow } from './dss'

function row(over: Partial<DssPriorityRow>): DssPriorityRow {
  return {
    rank: 1,
    rank_by_access_pct: 1,
    subdistrict_code: '100000',
    subdistrict_name_en: 'X',
    subdistrict_name_th: 'เอ็กซ์',
    district_code: '1000',
    district_name_en: 'D',
    district_name_th: 'ดี',
    people_without_access: 0,
    total_population: 0,
    access_pct: 0,
    share_ops_pct: 0,
    label: null,
    ...over,
  }
}

/** A small /api/dss/priority answer for 2025: names and figures from the real data, sub-district codes made up. */
export const DSS_FIXTURE: DssPriorityResponse = {
  year: 2025,
  district: null,
  criteria: { low_access_below_pct: 40, median_share_ops_pct: 0.2899203334509155 },
  bangkok: { subdistrict_count: 180, total_population: 5319579.999832, population_with_access: 1668233.2458928968, people_without_access: 3651346.754939, access_pct: 31.36024358963644, share_ops_pct: 0.7919 },
  labels: {
    few_ops: { subdistricts: 64, people_without_access: 1868218.2 },
    hard_to_reach: { subdistricts: 37, people_without_access: 1226236.4 },
    none: { subdistricts: 79, people_without_access: 556892.6 },
  },
  rows: [
    row({ rank: 1, rank_by_access_pct: 15, subdistrict_code: '102401', subdistrict_name_en: 'Samae Dam', subdistrict_name_th: 'แสมดำ', district_code: '1021', district_name_en: 'Bang Khun Thian', district_name_th: 'บางขุนเทียน', people_without_access: 124380.7, total_population: 139900, access_pct: 11.08, share_ops_pct: 0.0612, label: 'few_ops' }),
    row({ rank: 2, rank_by_access_pct: 10, subdistrict_code: '104601', subdistrict_name_en: 'Bang Chan', subdistrict_name_th: 'บางชัน', district_code: '1046', district_name_en: 'Khlong Sam Wa', district_name_th: 'คลองสามวา', people_without_access: 91281.3, total_population: 100000, access_pct: 8.72, share_ops_pct: 0.0581, label: 'few_ops' }),
    row({ rank: 4, rank_by_access_pct: 41, subdistrict_code: '101001', subdistrict_name_en: 'Min Buri', subdistrict_name_th: 'มีนบุรี', district_code: '1010', district_name_en: 'Min Buri', district_name_th: 'มีนบุรี', people_without_access: 78426, total_population: 97200, access_pct: 19.31, share_ops_pct: 0.4312, label: 'hard_to_reach' }),
    row({ rank: 120, rank_by_access_pct: 170, subdistrict_code: '100101', subdistrict_name_en: 'Phra Borom Maha Ratchawang', subdistrict_name_th: 'พระบรมมหาราชวัง', district_code: '1001', district_name_en: 'Phra Nakhon', district_name_th: 'พระนคร', people_without_access: 806, total_population: 6714, access_pct: 87.99, share_ops_pct: 10.28, label: null }),
  ],
}
