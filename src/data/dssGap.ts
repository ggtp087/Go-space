import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { apiGet } from './api/client'
import { createResourceCache, useResource, type ResourceState } from './resource'

// DSS function 2 — GET /api/dss/gap-grid (signed in), pre-computed by
// precompute/dss/gap_grid.py. Classes and the critical flag come from the
// server; the web only draws them.

export type GapClass = 1 | 2 | 3 | 4 | 5

export type GapCellProperties = { id: number; distance_m: number; class: GapClass; population: number; critical: boolean }

export type GapClassSummary = { class: GapClass; max_m: number | null; cells: number; population: number; critical_cells: number; critical_population: number }

export type GapGridResponse = {
  year: number
  subdistrict: {
    code: string
    name_en: string
    name_th: string
    district_code: string
    district_name_en: string
    district_name_th: string
    total_population: number
    people_without_access: number
  }
  threshold: { p75_population: number }
  classes: GapClassSummary[]
  people_outside: number
  service_area: Polygon | MultiPolygon | null
  cells: FeatureCollection<Polygon | MultiPolygon, GapCellProperties>
}

const gapCache = createResourceCache((key) => {
  const [year, subdistrict] = key.split(':')
  return apiGet<GapGridResponse>('dss/gap-grid', { year, subdistrict })
})

export function useGapGrid(year: number, subdistrictCode: string): ResourceState<GapGridResponse> & { retry: () => void } {
  const key = `${year}:${subdistrictCode}`
  const state = useResource(gapCache, subdistrictCode ? key : null)
  return { ...state, retry: () => gapCache.ensure(key) }
}
