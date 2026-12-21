import { Router } from 'express'
import { requireAuth } from '../auth.js'
import { query } from '../db.js'
import { LOW_ACCESS_BELOW_PCT, priorityLabel, type PriorityLabel } from '../dss.js'
import { badRequest, HttpError, parseAreaCode, parseEnum, parseInteger } from '../validate.js'
import { DEFAULT_YEAR } from '../yearRange.js'
import { resolveYear } from '../years.js'

export const dssRouter = Router()

type PriorityDbRow = {
  rank: number
  rank_by_access_pct: number
  subdistrict_code: string
  subdistrict_name_en: string
  subdistrict_name_th: string
  district_code: string
  district_name_en: string
  district_name_th: string
  people_without_access: number
  total_population: number
  access_pct: number
  share_ops_pct: number
  median_share_ops_pct: number
}

// All sub-districts of the year, ranked city-wide (a district filter only
// narrows the rows; ranks stay Bangkok ranks). Ties keep a stable order by code.
const PRIORITY_SQL = `
  with r as (
    select s.subdistrict_code, s.subdistrict_name_en, s.subdistrict_name_th,
           d.district_code, d.district_name_en, d.district_name_th,
           ar.total_population - ar.population_with_access as people_without_access,
           ar.total_population, ar.access_pct, ar.share_ops_pct
      from spatial.assessment_results ar
      join spatial.subdistricts s on s.subdistrict_id = ar.subdistrict_id
      join spatial.districts d on d.district_id = s.district_id
     where ar.assessment_id = $1
  )
  select row_number() over (order by people_without_access desc, subdistrict_code)::int as rank,
         rank() over (order by access_pct)::int as rank_by_access_pct,
         r.*,
         (select percentile_cont(0.5) within group (order by share_ops_pct) from r) as median_share_ops_pct
    from r
   order by rank`

// Bangkok: SUM the raw values first, then divide.
const BANGKOK_SQL = `
  select count(*)::int as subdistrict_count,
         sum(total_population) as total_population,
         sum(population_with_access) as population_with_access,
         sum(total_population) - sum(population_with_access) as people_without_access,
         sum(population_with_access) / nullif(sum(total_population), 0) * 100 as access_pct,
         sum(ops_area_sqm) / nullif(sum(total_area_sqm), 0) * 100 as share_ops_pct
    from spatial.assessment_results
   where assessment_id = $1`

type LabelKey = PriorityLabel | 'none'

/**
 * GET /api/dss/priority?year=&district= — signed in only.
 * Sub-districts ranked by people without access (city-wide rank, plus the
 * rank by access % from lowest), each with its cause label; the year's
 * median share, Bangkok totals and sub-district count / people per label
 * (always for all of Bangkok). year defaults to the latest; district (a
 * 4-digit code) narrows the rows.
 */
dssRouter.get('/dss/priority', requireAuth, async (req, res) => {
  const year = req.query.year === undefined ? DEFAULT_YEAR : parseInteger(req.query.year, 'year')
  let district: string | null = null
  if (req.query.district !== undefined && req.query.district !== '') {
    district = parseAreaCode(req.query.district, 'district')
    if (!/^\d{4}$/.test(district)) throw badRequest('district must be a 4-digit district code')
  }
  const info = await resolveYear(year)

  const [rows, [bangkok]] = await Promise.all([
    query<PriorityDbRow>('dss priority', PRIORITY_SQL, [info.assessment_id]),
    query<{
      subdistrict_count: number
      total_population: number
      population_with_access: number
      people_without_access: number
      access_pct: number
      share_ops_pct: number
    }>('dss bangkok', BANGKOK_SQL, [info.assessment_id]),
  ])
  if (rows.length === 0) throw new HttpError(500, `Data integrity: no results for year ${year}`)
  const median = rows[0].median_share_ops_pct

  const labelled = rows.map(({ median_share_ops_pct: _median, ...row }) => ({ ...row, label: priorityLabel(row.access_pct, row.share_ops_pct, median) }))

  const labels: Record<LabelKey, { subdistricts: number; people_without_access: number }> = {
    few_ops: { subdistricts: 0, people_without_access: 0 },
    hard_to_reach: { subdistricts: 0, people_without_access: 0 },
    none: { subdistricts: 0, people_without_access: 0 },
  }
  for (const row of labelled) {
    const bucket = labels[row.label ?? 'none']
    bucket.subdistricts += 1
    bucket.people_without_access += row.people_without_access
  }

  const shown = district ? labelled.filter((row) => row.district_code === district) : labelled
  if (district && shown.length === 0) throw new HttpError(404, `Unknown district ${district}`)

  res.json({
    year,
    district,
    criteria: { low_access_below_pct: LOW_ACCESS_BELOW_PCT, median_share_ops_pct: median },
    bangkok,
    labels,
    rows: shown,
  })
})

// --- DSS function 2: Gap Grid -------------------------------------------------
// Pre-computed by precompute/dss/gap_grid.py into spatial.dss_gap_grid and
// spatial.dss_gap_thresholds; this endpoint only reads them.

/** Distance classes as stored (upper bound included, metres; null = no upper bound). */
export const GAP_CLASSES = [
  { class: 1, max_m: 600 },
  { class: 2, max_m: 800 },
  { class: 3, max_m: 1200 },
  { class: 4, max_m: 2000 },
  { class: 5, max_m: null },
] as const

type GapCellRow = {
  pop_grid_id: number
  distance_m: number
  distance_class: number
  population: number
  is_critical: boolean
  geometry: unknown
}

/** Cells are ~88 m squares clipped at sub-district edges; 1 m keeps them exact while dropping redundant clip vertices. */
const CELL_SIMPLIFY_M = 1
const SERVICE_AREA_SIMPLIFY_M = 5

/**
 * GET /api/dss/gap-grid?year=&subdistrict= — signed in only.
 * The sub-district's cells outside the year's service area (GeoJSON, EPSG:4326)
 * with distance to the nearest open OPS, class and critical flag; people per
 * class; the year's P75 (critical threshold); the merged service area outline.
 */
dssRouter.get('/dss/gap-grid', requireAuth, async (req, res) => {
  const year = req.query.year === undefined ? DEFAULT_YEAR : parseInteger(req.query.year, 'year')
  if (req.query.subdistrict === undefined || req.query.subdistrict === '') throw badRequest('subdistrict is required')
  const code = parseAreaCode(req.query.subdistrict, 'subdistrict')
  if (!/^\d{6}$/.test(code)) throw badRequest('subdistrict must be a 6-digit sub-district code')
  const info = await resolveYear(year)

  const [area] = await query<{
    subdistrict_id: number
    subdistrict_code: string
    subdistrict_name_en: string
    subdistrict_name_th: string
    district_code: string
    district_name_en: string
    district_name_th: string
    total_population: number
    population_with_access: number
    service_area: unknown
  }>(
    'dss gap area',
    `select s.subdistrict_id, s.subdistrict_code, s.subdistrict_name_en, s.subdistrict_name_th,
            d.district_code, d.district_name_en, d.district_name_th,
            ar.total_population, ar.population_with_access,
            case when ar.result_geom is null then null
                 else ST_AsGeoJSON(ST_Transform(ST_SimplifyPreserveTopology(ar.result_geom, ${SERVICE_AREA_SIMPLIFY_M}), 4326), 6)::json end as service_area
       from spatial.subdistricts s
       join spatial.districts d on d.district_id = s.district_id
       left join spatial.assessment_results ar on ar.subdistrict_id = s.subdistrict_id and ar.assessment_id = $2
      where s.subdistrict_code = $1`,
    [code, info.assessment_id],
  )
  if (!area) throw new HttpError(404, `Unknown sub-district ${code}`)

  const [threshold] = await query<{ p75_population: number; critical_cell_count: number; critical_population: number }>(
    'dss gap threshold',
    'select p75_population, critical_cell_count, critical_population from spatial.dss_gap_thresholds where analysis_id = $1',
    [info.analysis_id],
  )
  if (!threshold) throw new HttpError(500, `Gap grid not computed for ${year} (run precompute/dss/gap_grid.py)`)

  const cells = await query<GapCellRow>(
    'dss gap cells',
    `select g.pop_grid_id, g.distance_m, g.distance_class, g.population, g.is_critical,
            ST_AsGeoJSON(ST_Transform(ST_SimplifyPreserveTopology(p.pop_grid_geom, ${CELL_SIMPLIFY_M}), 4326), 6)::json as geometry
       from spatial.dss_gap_grid g
       join spatial.population_grids p on p.pop_grid_id = g.pop_grid_id
      where g.analysis_id = $1 and g.subdistrict_id = $2
      order by g.pop_grid_id`,
    [info.analysis_id, area.subdistrict_id],
  )

  const classes = GAP_CLASSES.map((c) => ({ ...c, cells: 0, population: 0, critical_cells: 0, critical_population: 0 }))
  for (const cell of cells) {
    const bucket = classes[cell.distance_class - 1]
    bucket.cells += 1
    bucket.population += cell.population
    if (cell.is_critical) {
      bucket.critical_cells += 1
      bucket.critical_population += cell.population
    }
  }

  res.json({
    year,
    subdistrict: {
      code: area.subdistrict_code,
      name_en: area.subdistrict_name_en,
      name_th: area.subdistrict_name_th,
      district_code: area.district_code,
      district_name_en: area.district_name_en,
      district_name_th: area.district_name_th,
      total_population: area.total_population,
      people_without_access: area.total_population - area.population_with_access,
    },
    threshold: { p75_population: threshold.p75_population },
    classes,
    people_outside: classes.reduce((sum, c) => sum + c.population, 0),
    service_area: area.service_area,
    cells: {
      type: 'FeatureCollection',
      features: cells.map((cell) => ({
        type: 'Feature',
        geometry: cell.geometry,
        properties: {
          id: cell.pop_grid_id,
          distance_m: cell.distance_m,
          class: cell.distance_class,
          population: cell.population,
          critical: cell.is_critical,
        },
      })),
    },
  })
})

// --- DSS function 3: recommended sites for new open public space ------------
// Pre-computed by precompute/dss/recommend.py into spatial.dss_recommendations
// (2025 only); this endpoint only reads it.

/** The only year with recommendations. */
export const RECOMMEND_YEAR = 2025
export const RECOMMEND_SCOPES = ['citywide', 'subdistrict'] as const
const RECOMMEND_SERVICE_AREA_SIMPLIFY_M = 2

type RecommendationRow = {
  rank: number
  subdistrict_code: string
  subdistrict_name_en: string
  subdistrict_name_th: string
  district_code: string
  district_name_en: string
  district_name_th: string
  access_pct: number
  share_ops_pct: number
  lon: number
  lat: number
  snap_m: number
  people_gained: number
  people_gained_subdistrict: number
  subdistrict_access_before: number
  subdistrict_access_after: number
  bangkok_access_before: number
  bangkok_access_after: number
  share_before: number
  share_after: number
  assumed_area_sqm: number
  service_area: unknown
}

/**
 * GET /api/dss/recommendations?scope=citywide|subdistrict&subdistrict= — signed in only.
 * Recommended sites for new open public space in 2025, in greedy order:
 * the citywide top 20, or the top 5 of one sub-district (6-digit code).
 * Before -> after figures are cumulative within the list (if built in this
 * order). Each site carries its sub-district's function 1 label. A
 * sub-district without critical cells has no sites (critical_cells: 0).
 */
dssRouter.get('/dss/recommendations', requireAuth, async (req, res) => {
  const scope = parseEnum(req.query.scope, 'scope', RECOMMEND_SCOPES, 'citywide')
  let code: string | null = null
  if (scope === 'subdistrict') {
    if (req.query.subdistrict === undefined || req.query.subdistrict === '') throw badRequest('subdistrict is required when scope=subdistrict')
    code = parseAreaCode(req.query.subdistrict, 'subdistrict')
    if (!/^\d{6}$/.test(code)) throw badRequest('subdistrict must be a 6-digit sub-district code')
  } else if (req.query.subdistrict !== undefined) {
    throw badRequest('subdistrict is only used with scope=subdistrict')
  }
  const info = await resolveYear(RECOMMEND_YEAR)

  type ScopeArea = { subdistrict_id: number; subdistrict_code: string; subdistrict_name_en: string; subdistrict_name_th: string }
  let scopeArea: ScopeArea | null = null
  if (code) {
    const found = await query<ScopeArea>(
      'dss recommend area',
      'select subdistrict_id, subdistrict_code, subdistrict_name_en, subdistrict_name_th from spatial.subdistricts where subdistrict_code = $1',
      [code],
    )
    scopeArea = found[0] ?? null
    if (!scopeArea) throw new HttpError(404, `Unknown sub-district ${code}`)
  }

  const [[summary], [critical], rows] = await Promise.all([
    query<{ lists: number; method: string | null; assumed_area_sqm: number | null; median_share_ops_pct: number; bangkok_access_pct: number }>(
      'dss recommend summary',
      `select (select count(*)::int from spatial.dss_recommendations where analysis_id = $1) as lists,
              (select method from spatial.dss_recommendations where analysis_id = $1 limit 1) as method,
              (select assumed_area_sqm from spatial.dss_recommendations where analysis_id = $1 limit 1) as assumed_area_sqm,
              (select percentile_cont(0.5) within group (order by share_ops_pct) from spatial.assessment_results where assessment_id = $2)
                as median_share_ops_pct,
              (select sum(population_with_access) / nullif(sum(total_population), 0) * 100 from spatial.assessment_results where assessment_id = $2)
                as bangkok_access_pct`,
      [info.analysis_id, info.assessment_id],
    ),
    query<{ cells: number }>(
      'dss recommend critical',
      'select count(*)::int as cells from spatial.dss_gap_grid where analysis_id = $1 and is_critical and ($2::int is null or subdistrict_id = $2)',
      [info.analysis_id, scopeArea?.subdistrict_id ?? null],
    ),
    query<RecommendationRow>(
      'dss recommendations',
      `select r.rank, s.subdistrict_code, s.subdistrict_name_en, s.subdistrict_name_th,
              d.district_code, d.district_name_en, d.district_name_th, ar.access_pct, ar.share_ops_pct,
              ST_X(ST_Transform(r.site_geom, 4326)) as lon, ST_Y(ST_Transform(r.site_geom, 4326)) as lat, r.snap_m,
              r.people_gained, r.people_gained_subdistrict, r.subdistrict_access_before, r.subdistrict_access_after,
              r.bangkok_access_before, r.bangkok_access_after, r.share_before, r.share_after, r.assumed_area_sqm,
              ST_AsGeoJSON(ST_Transform(ST_SimplifyPreserveTopology(r.service_area_geom, ${RECOMMEND_SERVICE_AREA_SIMPLIFY_M}), 4326), 6)::json
                as service_area
         from spatial.dss_recommendations r
         join spatial.subdistricts s on s.subdistrict_id = r.subdistrict_id
         join spatial.districts d on d.district_id = s.district_id
         join spatial.assessment_results ar on ar.assessment_id = $2 and ar.subdistrict_id = r.subdistrict_id
        where r.analysis_id = $1 and r.scope = $3 and r.scope_subdistrict_id is not distinct from $4::int
        order by r.rank`,
      [info.analysis_id, info.assessment_id, scope, scopeArea?.subdistrict_id ?? null],
    ),
  ])
  if (!summary || summary.lists === 0) throw new HttpError(500, `Recommendations not computed for ${RECOMMEND_YEAR} (run precompute/dss/recommend.py)`)
  const median = summary.median_share_ops_pct

  res.json({
    year: RECOMMEND_YEAR,
    scope,
    subdistrict: scopeArea
      ? { code: scopeArea.subdistrict_code, name_en: scopeArea.subdistrict_name_en, name_th: scopeArea.subdistrict_name_th }
      : null,
    critical_cells: critical.cells,
    assumed_area_sqm: summary.assumed_area_sqm,
    method: summary.method,
    criteria: { low_access_below_pct: LOW_ACCESS_BELOW_PCT, median_share_ops_pct: median },
    bangkok_access_pct: summary.bangkok_access_pct,
    sites: rows.map((r) => ({
      rank: r.rank,
      subdistrict: {
        code: r.subdistrict_code,
        name_en: r.subdistrict_name_en,
        name_th: r.subdistrict_name_th,
        district_code: r.district_code,
        district_name_en: r.district_name_en,
        district_name_th: r.district_name_th,
        access_pct: r.access_pct,
        share_ops_pct: r.share_ops_pct,
        label: priorityLabel(r.access_pct, r.share_ops_pct, median),
      },
      point: [r.lon, r.lat],
      snap_m: r.snap_m,
      people_gained: r.people_gained,
      people_gained_subdistrict: r.people_gained_subdistrict,
      subdistrict_access_before: r.subdistrict_access_before,
      subdistrict_access_after: r.subdistrict_access_after,
      bangkok_access_before: r.bangkok_access_before,
      bangkok_access_after: r.bangkok_access_after,
      share_before: r.share_before,
      share_after: r.share_after,
    })),
    service_areas: {
      type: 'FeatureCollection',
      features: rows.map((r) => ({ type: 'Feature', geometry: r.service_area, properties: { rank: r.rank } })),
    },
  })
})
