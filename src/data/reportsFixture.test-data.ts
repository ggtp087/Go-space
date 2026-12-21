import type { ApiResultRow, ApiResultsResponse, ApiYearsResponse } from './api/client'
import type { ReportAggregates } from './reports'
import { BANG_CHAN_2022, GROWTH_NO_OPS } from './dssChangeFixture.test-data'

// Report fixtures: real area codes (the bundled boundaries name them), made-up
// figures. Sam Sen Nok (101704) in Huai Khwang (1017); Din Daeng (1026).

export const REPORT_YEARS: ApiYearsResponse = {
  years: [
    { year: 2024, analysis_id: 8, population_year: 2024 },
    { year: 2025, analysis_id: 9, population_year: 2025 },
  ],
  default_year: 2025,
}

const counts = { open_space: 1, public_park: 2, park_15min: 1, sports_ground: 1 }

function row(id: string, parent: string | null, f: { area: number; ops: number; pop: number; withAccess: number }): ApiResultRow {
  return {
    id,
    name_en: id,
    name_th: id,
    parent_id: parent,
    total_area_sqm: f.area,
    ops_area_sqm: f.ops,
    share_ops_pct: (f.ops / f.area) * 100,
    total_population: f.pop,
    population_with_access: f.withAccess,
    access_pct: (f.withAccess / f.pop) * 100,
    ops_count: counts,
  }
}

/** /api/results?year=&level= for the two fixture years. */
export function reportResults(year: number, level: string): ApiResultsResponse {
  const grow = year === 2025 ? 1.01 : 1
  const rows =
    level === 'bangkok'
      ? [row('bangkok', null, { area: 1_571_950_000, ops: 12_450_000, pop: 5_319_580 * grow, withAccess: 1_668_233 * grow })]
      : level === 'district'
        ? [
            row('1017', null, { area: 16_320_000, ops: 70_000, pop: 84_340 * grow, withAccess: 17_686 }),
            row('1026', null, { area: 8_460_000, ops: 200_000, pop: 105_430, withAccess: 52_321 }),
          ]
        : [row('101704', '1017', { area: 5_350_000, ops: 9_965, pop: 35_747 * grow, withAccess: 4_983 })]
  return { year, level, rows }
}

export function reportAggregates(code: string, year: number, level: ReportAggregates['area']['level']): ReportAggregates {
  return {
    year,
    previous_year: year - 1,
    threshold_people: 500,
    unknown_opening_year_note: false,
    area: { level, code, name_en: code, name_th: code },
    total_population: 35_747,
    population_with_access: 4_983,
    people_without_access: 30_764,
    gap: {
      classes: [
        { class: 1, max_m: 600, cells: 10, population: 452, critical_cells: 0, critical_population: 0 },
        { class: 2, max_m: 800, cells: 20, population: 2_476, critical_cells: 0, critical_population: 0 },
        { class: 3, max_m: 1200, cells: 60, population: 9_794, critical_cells: 0, critical_population: 0 },
        { class: 4, max_m: 2000, cells: 90, population: 15_512, critical_cells: 80, critical_population: 14_239 },
        { class: 5, max_m: null, cells: 15, population: 2_529, critical_cells: 14, critical_population: 2_410 },
      ],
      people_outside: 30_763,
      critical_population: 16_649,
    },
    change: level === 'subdistrict' ? { ...GROWTH_NO_OPS, rise: 1_757 } : { ...BANG_CHAN_2022, alert: false },
    subdistrict_first_sites: [],
  }
}
