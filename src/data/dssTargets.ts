import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiGet } from './api/client'
import { createResourceCache, useResource, type ResourceState } from './resource'
import type { DssLabel } from './dss'

// DSS function 4 — GET /api/dss/targets (signed in). Measures are computed on
// the server (server/src/dss.ts); the web only shows them.

export type TargetMeasures = {
  total_population: number
  population_with_access: number
  access_pct: number
  target_pct: number
  gap_pct_points: number
  people_needed: number
  access_800m_people: number
  access_800m_pct: number
  ops_area_sqm: number
  ops_sqm_per_person: number
}

export type TargetSubdistrictRow = TargetMeasures & {
  subdistrict_code: string
  subdistrict_name_en: string
  subdistrict_name_th: string
  district_code: string
  district_name_en: string
  district_name_th: string
  label: DssLabel | null
}

export type TargetPathSite = { rank: number; people_gained: number; subdistrict_access_after: number }

export type TargetPath =
  | { available: false; reason: 'level' | 'year' }
  | {
      available: true
      label: DssLabel | null
      sites: TargetPathSite[]
      /** 0 = already at the target; null = the list is not enough. */
      sites_needed: number | null
      reached: boolean
      reached_access_pct: number
      sites_available: number
    }

export type TargetsResponse = {
  year: number
  area: { code: string; level: 'bangkok' | 'district' | 'subdistrict'; name_en: string; name_th: string }
  target_pct: number
  green_target_sqm_per_person: number
  walk_m: number
  criteria: { low_access_below_pct: number; median_share_ops_pct: number }
  totals: TargetMeasures
  path: TargetPath
  subdistricts: TargetSubdistrictRow[]
  /** Bangkok only: the 50 districts with the same measures (sums first), labelled with the median of the 50 districts. */
  districts?: TargetDistrictRow[]
  district_median_share_ops_pct?: number | null
}

export type TargetDistrictRow = TargetMeasures & {
  district_code: string
  district_name_en: string
  district_name_th: string
  label: DssLabel | null
}

/** Default 50%, adapted from Green Bangkok 2030 (BMA), whose target is public green space within 400 m covering at least 50% of Bangkok's area; here it applies to the share of people within a 400 m walk. */
export const DEFAULT_TARGET_PCT = 50

const targetsCache = createResourceCache((key) => {
  const [year, area, target] = key.split(':')
  return apiGet<TargetsResponse>('dss/targets', { year, area, target })
})

export function useDssTargets(year: number, area: string, target: number): ResourceState<TargetsResponse> & { retry: () => void } {
  const key = `${year}:${area}:${target}`
  const state = useResource(targetsCache, key)
  return { ...state, retry: () => targetsCache.ensure(key) }
}

/** The same rule as the API: 0-100, at most one decimal. */
export function parseTargetText(text: string): number | null {
  const raw = text.trim()
  if (!/^\d{1,3}(\.\d)?$/.test(raw)) return null
  const value = Number(raw)
  return value <= 100 ? value : null
}

/** The access target, kept in the URL (?target=); default 50 (not written to the URL). */
export function useTargetParam(): [number, (value: number) => void] {
  const [params, setParams] = useSearchParams()
  const target = parseTargetText(params.get('target') ?? '') ?? DEFAULT_TARGET_PCT
  const setTarget = useCallback(
    (value: number) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          if (value === DEFAULT_TARGET_PCT) next.delete('target')
          else next.set('target', String(value))
          return next
        },
        { replace: true },
      ),
    [setParams],
  )
  return [target, setTarget]
}
