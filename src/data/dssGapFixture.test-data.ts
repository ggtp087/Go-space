import type { GapGridResponse } from './dssGap'

const square = (lon: number, lat: number) => ({
  type: 'Polygon' as const,
  coordinates: [[[lon, lat], [lon + 0.0008, lat], [lon + 0.0008, lat + 0.0008], [lon, lat + 0.0008], [lon, lat]]],
})

/** A small /api/dss/gap-grid answer (Tha Raeng, 2025) — class totals add up to people_outside. */
export const GAP_FIXTURE: GapGridResponse = {
  year: 2025,
  subdistrict: {
    code: '100508',
    name_en: 'Tha Raeng',
    name_th: 'ท่าแร้ง',
    district_code: '1005',
    district_name_en: 'Bang Khen',
    district_name_th: 'บางเขน',
    total_population: 97510,
    people_without_access: 83922.6,
  },
  threshold: { p75_population: 31.3412 },
  classes: [
    { class: 1, max_m: 600, cells: 120, population: 1718.2, critical_cells: 0, critical_population: 0 },
    { class: 2, max_m: 800, cells: 300, population: 7659.4, critical_cells: 0, critical_population: 0 },
    { class: 3, max_m: 1200, cells: 800, population: 22711, critical_cells: 0, critical_population: 0 },
    { class: 4, max_m: 2000, cells: 1100, population: 35823, critical_cells: 500, critical_population: 21000.4 },
    { class: 5, max_m: null, cells: 500, population: 16011, critical_cells: 200, critical_population: 8000 },
  ],
  people_outside: 83922.6,
  service_area: square(100.62, 13.86),
  cells: {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: square(100.63, 13.87), properties: { id: 1, distance_m: 1530.4, class: 4, population: 40.2, critical: true } },
      { type: 'Feature', geometry: square(100.631, 13.871), properties: { id: 2, distance_m: 420, class: 1, population: 12, critical: false } },
    ],
  },
}
