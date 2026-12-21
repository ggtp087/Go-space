import type { Year } from '../years'
import { apiGet, type ApiResultRow, type ApiResultsResponse, type ApiYear, type ApiYearsResponse } from './client'

// Results for every year and level, loaded once before the app renders
// (≈2,000 small rows). Map/Dashboard/Comparison then read them
// synchronously through data/results.ts. District and Bangkok rows are the
// server's SQL sums — never re-aggregated here. If this load fails the app
// shows an error with a retry button (main.tsx); there is no fallback data.

type StoredResult = Omit<ApiResultRow, 'id' | 'name_en' | 'name_th' | 'parent_id'>

const resultsByKey = new Map<string, StoredResult>()
let yearInfo: ApiYear[] = []
let defaultYear: Year | null = null

function key(areaId: string, year: number): string {
  return `${areaId}__${year}`
}

const LEVELS = ['subdistrict', 'district', 'bangkok'] as const

export async function loadApiStore(): Promise<void> {
  const years = await apiGet<ApiYearsResponse>('years')
  if (years.years.length === 0) throw new Error('The API returned no analysis years.')
  if (!years.years.some((y) => y.year === years.default_year)) throw new Error(`The API's default year ${years.default_year} is not one of its years.`)

  const responses = await Promise.all(
    years.years.map((y) => y.year).flatMap((year) => LEVELS.map((level) => apiGet<ApiResultsResponse>('results', { year, level }))),
  )

  resultsByKey.clear()
  for (const response of responses) {
    for (const row of response.rows) {
      const { id, ...stats } = row
      resultsByKey.set(key(id, response.year), stats)
    }
  }
  yearInfo = years.years
  defaultYear = years.default_year
}

let loading: Promise<void> | null = null

/** Loads the store once (after sign-in: /api/years and /api/results need a session); a failed load can be retried. */
export function ensureApiStore(): Promise<void> {
  loading ??= loadApiStore().catch((error: unknown) => {
    loading = null
    throw error
  })
  return loading
}

export function isApiStoreLoaded(): boolean {
  return yearInfo.length > 0
}

/** A sub-district's, district's, or Bangkok's result for the year; undefined for an unknown id or year. */
export function getApiResult(areaId: string, year: number): StoredResult | undefined {
  return resultsByKey.get(key(areaId, year))
}

/** The analysis years the API serves (spatial.analysis.analysis_year), ascending. */
export function getAvailableYears(): Year[] {
  return yearInfo.map((y) => y.year)
}

/** The year the app opens on (the API's default_year; checked to be one of the years at load). */
export function getDefaultYear(): Year {
  if (defaultYear === null) throw new Error('getDefaultYear() called before loadApiStore()')
  return defaultYear
}

/** Every loaded result with its area id and year (dev checks over the whole data set). */
export function getAllApiResults(): { areaId: string; year: number; result: StoredResult }[] {
  return [...resultsByKey].map(([k, result]) => {
    const [areaId, year] = k.split('__')
    return { areaId, year: Number(year), result }
  })
}
