import { ApiError, apiGet, reportUnauthorized, type ApiOpsCollection, type ApiServiceAreas } from './api/client'
import { createResourceCache, useResource, type ResourceState } from './resource'
import type { AccessChange } from './dssChange'
import type { GapClass } from './dssGap'
import { RECOMMEND_YEAR } from './dssRecommend'

// Report generation (/reports): the print route's parameters, the report's
// area figures (GET /api/reports/aggregates), its map data, and the PDF
// download (POST /api/reports/pdf, rendered on the server from the print
// route with headless Chromium).

export type ReportScope = 'subdistrict' | 'district' | 'bangkok'
export type ReportLanguage = 'en' | 'th'
export type ReportParams = { scope: ReportScope; code: string; year: number; lang: ReportLanguage }

const CODE_PATTERN: Record<ReportScope, RegExp> = { subdistrict: /^\d{6}$/, district: /^\d{4}$/, bangkok: /^bangkok$/ }

/** The print route's query (?scope=&code=&year=&lang=), or null when any part is missing or invalid. */
export function parseReportParams(search: URLSearchParams, years: readonly number[]): ReportParams | null {
  const scope = search.get('scope')
  const code = search.get('code') ?? (scope === 'bangkok' ? 'bangkok' : null)
  const year = Number(search.get('year'))
  const lang = search.get('lang')
  if (scope !== 'subdistrict' && scope !== 'district' && scope !== 'bangkok') return null
  if (!code || !CODE_PATTERN[scope].test(code)) return null
  if (!years.includes(year)) return null
  if (lang !== 'en' && lang !== 'th') return null
  return { scope, code, year, lang }
}

export function reportPrintPath(p: ReportParams): string {
  return `/reports/print?${new URLSearchParams({ scope: p.scope, code: p.code, year: String(p.year), lang: p.lang }).toString()}`
}

/** GO-SPAce_<scope>_<code>_<year>_<lang>.pdf (= the server's Content-Disposition name). */
export function reportFileName(p: ReportParams): string {
  return `GO-SPAce_${p.scope}_${p.code}_${p.year}_${p.lang}.pdf`
}

export type ReportSectionId =
  | 'keyFigures'
  | 'map'
  | 'comparison'
  | 'priority'
  | 'gap'
  | 'target'
  | 'sites'
  | 'change'
  | 'alerts'
  | 'subdistricts'
  | 'topPriority'
  | 'method'

/** The report's sections, in order, for each scope. Sites appear for every year (with a "2025 only" note otherwise). */
export function reportSections(scope: ReportScope): ReportSectionId[] {
  if (scope === 'subdistrict') return ['keyFigures', 'map', 'comparison', 'priority', 'gap', 'target', 'sites', 'change', 'method']
  if (scope === 'district') return ['keyFigures', 'map', 'comparison', 'gap', 'target', 'change', 'subdistricts', 'alerts', 'sites', 'method']
  return ['keyFigures', 'map', 'comparison', 'gap', 'target', 'change', 'topPriority', 'sites', 'alerts', 'method']
}

export function hasRecommendations(year: number): boolean {
  return year === RECOMMEND_YEAR
}

export type ReportGapClass = { class: GapClass; max_m: number | null; cells: number; population: number; critical_cells: number; critical_population: number }

export type ReportFirstSite = {
  subdistrict_code: string
  subdistrict_name_en: string
  subdistrict_name_th: string
  people_gained: number
  subdistrict_access_before: number
  subdistrict_access_after: number
}

export type ReportAggregates = {
  year: number
  previous_year: number | null
  threshold_people: number
  unknown_opening_year_note: boolean
  area: { level: ReportScope; code: string; name_en: string; name_th: string }
  total_population: number
  population_with_access: number
  people_without_access: number
  gap: { classes: ReportGapClass[]; people_outside: number; critical_population: number }
  /** Same shape as /api/dss/change; for a district or Bangkok, the summed split (alert is always false there). */
  change: AccessChange | null
  subdistrict_first_sites: ReportFirstSite[]
}

const aggregatesCache = createResourceCache((key) => {
  const [area, year] = key.split(':')
  return apiGet<ReportAggregates>('reports/aggregates', { area, year })
})

export function useReportAggregates(code: string, year: number): ResourceState<ReportAggregates> {
  return useResource(aggregatesCache, `${code}:${year}`)
}

export type ReportMapData = { ops: ApiOpsCollection; serviceAreas: ApiServiceAreas }

const mapDataCache = createResourceCache(async (key) => {
  const [year, bbox] = key.split('|')
  const [ops, serviceAreas] = await Promise.all([apiGet<ApiOpsCollection>('ops', { year, bbox }), apiGet<ApiServiceAreas>('service-areas', { year, bbox })])
  return { ops, serviceAreas }
})

/** OPS points and their service areas in the bbox (minLon,minLat,maxLon,maxLat); null key = not needed (Bangkok's choropleth). */
export function useReportMapData(year: number, bbox: string | null): ResourceState<ReportMapData> {
  return useResource(mapDataCache, bbox === null ? null : `${year}|${bbox}`)
}

export type ReportDownloadError = 'busy' | 'rateLimited' | 'timeout' | 'session' | 'failed'

/** Why a download failed, from the server's answer. */
export function downloadErrorKind(error: unknown): ReportDownloadError {
  if (!(error instanceof ApiError)) return 'failed'
  if (error.status === 401) return 'session'
  if (error.status === 429) return 'rateLimited'
  if (error.status === 503) return 'busy'
  if (error.status === 504) return 'timeout'
  return 'failed'
}

/** POST /api/reports/pdf; the PDF as a Blob, or an ApiError. */
export async function requestReportPdf(p: ReportParams): Promise<Blob> {
  const response = await fetch('/api/reports/pdf', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/pdf', 'Content-Type': 'application/json' },
    body: JSON.stringify(p),
  })
  if (!response.ok) {
    if (response.status === 401) reportUnauthorized('reports/pdf')
    let message = `${response.status} ${response.statusText}`
    let code: string | undefined
    try {
      const body = (await response.json()) as { error?: string; code?: string }
      message = body.error ?? message
      code = body.code
    } catch {
      // Non-JSON error body.
    }
    throw new ApiError(response.status, message, code)
  }
  return response.blob()
}
