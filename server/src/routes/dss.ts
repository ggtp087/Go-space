import { Router } from 'express'
import { requireAuth } from '../auth.js'
import { query } from '../db.js'
import {
  DEFAULT_ACCESS_TARGET_PCT,
  DISTRICT_UNSERVED_RISE_ALERT,
  GREEN_BANGKOK_SQM_PER_PERSON,
  isUnservedAlert,
  isValidTargetText,
  LOW_ACCESS_BELOW_PCT,
  pathToTarget,
  priorityLabel,
  targetMeasures,
  UNKNOWN_OPENING_YEAR,
  UNSERVED_RISE_ALERT,
  unservedRise,
  WALK_800_M,
  type PriorityLabel,
} from '../dss.js'
import { districtChanges, districtGapGrid, districtPriority, districtRecommendationsComputed, districtSites, findDistrict } from '../dssDistrict.js'
import { badRequest, HttpError, parseAreaCode, parseEnum, parseInteger } from '../validate.js'
import { DEFAULT_YEAR, MIN_YEAR } from '../yearRange.js'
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

export const DSS_LEVELS = ['subdistrict', 'district'] as const

/** An optional 4-digit district code parameter. */
function parseDistrictCode(value: unknown, name = 'district'): string {
  const code = parseAreaCode(value, name)
  if (!/^\d{4}$/.test(code)) throw badRequest(`${name} must be a 4-digit district code`)
  return code
}

async function requireDistrict(code: string) {
  const district = await findDistrict(code)
  if (!district) throw new HttpError(404, `Unknown district ${code}`)
  return district
}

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
  const level = parseEnum(req.query.level, 'level', DSS_LEVELS, 'subdistrict')
  if (level === 'district') {
    if (req.query.district !== undefined) throw badRequest('district cannot be combined with level=district')
    const info = await resolveYear(year)
    const [result, [bangkok]] = await Promise.all([districtPriority(info.assessment_id), query('dss bangkok', BANGKOK_SQL, [info.assessment_id])])
    res.json({
      year,
      level,
      district: null,
      criteria: { low_access_below_pct: LOW_ACCESS_BELOW_PCT, median_share_ops_pct: result.median },
      bangkok,
      labels: result.labels,
      rows: result.rows,
    })
    return
  }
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
    level,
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
  if (req.query.district !== undefined && req.query.district !== '') {
    if (req.query.subdistrict !== undefined) throw badRequest('give either subdistrict or district, not both')
    const district = await requireDistrict(parseDistrictCode(req.query.district))
    const info = await resolveYear(year)
    const [threshold] = await query<{ p75_population: number }>('dss gap threshold', 'select p75_population from spatial.dss_gap_thresholds where analysis_id = $1', [
      info.analysis_id,
    ])
    if (!threshold) throw new HttpError(500, `Gap grid not computed for ${year} (run precompute/dss/gap_grid.py)`)
    const { area, classRows, shapes } = await districtGapGrid(info.analysis_id, info.assessment_id, district)
    const classes = GAP_CLASSES.map((c) => {
      const row = classRows.find((r) => r.distance_class === c.class)
      return { ...c, cells: row?.cells ?? 0, population: row?.population ?? 0, critical_cells: row?.critical_cells ?? 0, critical_population: row?.critical_population ?? 0 }
    })
    res.json({
      year,
      level: 'district',
      district: {
        code: district.district_code,
        name_en: district.district_name_en,
        name_th: district.district_name_th,
        total_population: area.total_population,
        people_without_access: area.total_population - area.population_with_access,
      },
      threshold: { p75_population: threshold.p75_population },
      classes,
      people_outside: classes.reduce((sum, c) => sum + c.population, 0),
      critical_population: classes.reduce((sum, c) => sum + c.critical_population, 0),
      service_area: area.service_area,
      // Dissolved by distance class and critical flag (the cells themselves are on each sub-district's page).
      shapes,
    })
    return
  }
  if (req.query.subdistrict === undefined || req.query.subdistrict === '') throw badRequest('subdistrict is required (or district)')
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
export const RECOMMEND_SCOPES = ['citywide', 'subdistrict', 'district'] as const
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
  if (scope === 'district') {
    if (req.query.subdistrict !== undefined) throw badRequest('subdistrict is only used with scope=subdistrict')
    if (req.query.district === undefined || req.query.district === '') throw badRequest('district is required when scope=district')
    const district = await requireDistrict(parseDistrictCode(req.query.district))
    const info = await resolveYear(RECOMMEND_YEAR)
    if (!(await districtRecommendationsComputed(info.analysis_id)))
      throw new HttpError(500, `District recommendations not computed for ${RECOMMEND_YEAR} (run precompute/dss/recommend_district.py)`)
    const [priority, sites, [critical], [subdistrictMedian]] = await Promise.all([
      districtPriority(info.assessment_id),
      districtSites(info.analysis_id, district.district_id),
      query<{ cells: number }>(
        'dss district critical',
        `select count(*)::int as cells from spatial.dss_gap_grid g join spatial.subdistricts s on s.subdistrict_id = g.subdistrict_id
          where g.analysis_id = $1 and g.is_critical and s.district_id = $2`,
        [info.analysis_id, district.district_id],
      ),
      query<{ median: number; assumed: number; method: string | null }>(
        'dss district recommend summary',
        `select (select percentile_cont(0.5) within group (order by share_ops_pct) from spatial.assessment_results where assessment_id = $1) as median,
                (select assumed_area_sqm from spatial.dss_district_recommendations where analysis_id = $2 limit 1) as assumed,
                (select method from spatial.dss_district_recommendations where analysis_id = $2 limit 1) as method`,
        [info.assessment_id, info.analysis_id],
      ),
    ])
    const row = priority.rows.find((r) => r.district_code === district.district_code)!
    const siteLabels = await query<{ subdistrict_code: string; access_pct: number; share_ops_pct: number }>(
      'dss district site sub-districts',
      `select s.subdistrict_code, ar.access_pct, ar.share_ops_pct from spatial.assessment_results ar join spatial.subdistricts s on s.subdistrict_id = ar.subdistrict_id
        where ar.assessment_id = $1 and s.subdistrict_code = any($2::text[])`,
      [info.assessment_id, sites.map((x) => x.subdistrict_code)],
    )
    const sdLabel = new Map(siteLabels.map((r) => [r.subdistrict_code, priorityLabel(r.access_pct, r.share_ops_pct, subdistrictMedian.median)]))
    res.json({
      year: RECOMMEND_YEAR,
      scope,
      district: {
        code: district.district_code,
        name_en: district.district_name_en,
        name_th: district.district_name_th,
        access_pct: row.access_pct,
        share_ops_pct: row.share_ops_pct,
        label: row.label,
      },
      critical_cells: critical.cells,
      assumed_area_sqm: subdistrictMedian.assumed,
      method: subdistrictMedian.method,
      criteria: { low_access_below_pct: LOW_ACCESS_BELOW_PCT, median_share_ops_pct: priority.median },
      sites: sites.map((x) => ({
        rank: x.rank,
        subdistrict: { code: x.subdistrict_code, name_en: x.subdistrict_name_en, name_th: x.subdistrict_name_th, label: sdLabel.get(x.subdistrict_code) ?? null },
        point: [x.lon, x.lat],
        snap_m: x.snap_m,
        people_gained: x.people_gained,
        people_gained_district: x.people_gained_district,
        district_access_before: x.district_access_before,
        district_access_after: x.district_access_after,
        bangkok_access_before: x.bangkok_access_before,
        bangkok_access_after: x.bangkok_access_after,
        share_before: x.share_before,
        share_after: x.share_after,
      })),
      service_areas: { type: 'FeatureCollection', features: sites.map((x) => ({ type: 'Feature', geometry: x.service_area, properties: { rank: x.rank } })) },
    })
    return
  }
  if (req.query.district !== undefined) throw badRequest('district is only used with scope=district')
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

// --- DSS function 4: gap to targets -------------------------------------------
// Existing data only: assessment_results, the Gap Grid (800 m access) and the
// function 3 sub-district lists (path to the target, 2025).

type TargetDbRow = {
  subdistrict_id: number
  subdistrict_code: string
  subdistrict_name_en: string
  subdistrict_name_th: string
  district_code: string
  district_name_en: string
  district_name_th: string
  total_population: number
  population_with_access: number
  ops_area_sqm: number
  share_ops_pct: number
  access_pct: number
  people_within_800m_outside: number
  median_share_ops_pct: number
}

function parseTarget(value: unknown): number {
  if (value === undefined || value === '') return DEFAULT_ACCESS_TARGET_PCT
  if (Array.isArray(value)) throw badRequest('target must be given once')
  const raw = String(value).trim()
  if (!isValidTargetText(raw)) throw badRequest('target must be a number from 0 to 100 (at most 1 decimal)')
  return Number(raw)
}

/**
 * GET /api/dss/targets?year=&area=&target= — signed in only.
 * For the area (bangkok, a district or a sub-district; SUM then divide):
 * gap to the user's access target (% points and people), 800 m access from
 * the Gap Grid, OPS m2 per person vs the Green Bangkok 2030 target, every
 * sub-district of the area with the same measures, and — for a sub-district
 * in 2025 — the path to the target through its recommended sites.
 */
dssRouter.get('/dss/targets', requireAuth, async (req, res) => {
  const year = req.query.year === undefined ? DEFAULT_YEAR : parseInteger(req.query.year, 'year')
  const area = req.query.area === undefined || req.query.area === '' ? 'bangkok' : parseAreaCode(req.query.area, 'area')
  const target = parseTarget(req.query.target)
  const info = await resolveYear(year)
  const level = area === 'bangkok' ? 'bangkok' : area.length === 4 ? 'district' : 'subdistrict'

  const [grid] = await query<{ n: number }>('dss targets grid check', 'select count(*)::int as n from spatial.dss_gap_thresholds where analysis_id = $1', [
    info.analysis_id,
  ])
  if (!grid || grid.n === 0) throw new HttpError(500, `Gap grid not computed for ${year} (run precompute/dss/gap_grid.py)`)

  const rows = await query<TargetDbRow>(
    'dss targets',
    `with r as (
       select ar.subdistrict_id, s.subdistrict_code, s.subdistrict_name_en, s.subdistrict_name_th,
              d.district_code, d.district_name_en, d.district_name_th,
              ar.total_population, ar.population_with_access, ar.ops_area_sqm, ar.share_ops_pct, ar.access_pct
         from spatial.assessment_results ar
         join spatial.subdistricts s on s.subdistrict_id = ar.subdistrict_id
         join spatial.districts d on d.district_id = s.district_id
        where ar.assessment_id = $1),
     near as (
       select subdistrict_id, sum(population) as people
         from spatial.dss_gap_grid
        where analysis_id = $2 and distance_m <= ${WALK_800_M}
        group by subdistrict_id)
     select r.*, coalesce(near.people, 0) as people_within_800m_outside,
            (select percentile_cont(0.5) within group (order by share_ops_pct) from r) as median_share_ops_pct
       from r left join near using (subdistrict_id)
      where $3 = 'bangkok' or r.district_code = $3 or r.subdistrict_code = $3
      order by r.subdistrict_code`,
    [info.assessment_id, info.analysis_id, area],
  )
  if (rows.length === 0) throw new HttpError(404, `Unknown area ${area}`)
  const median = rows[0].median_share_ops_pct

  const sum = (key: 'total_population' | 'population_with_access' | 'ops_area_sqm' | 'people_within_800m_outside') =>
    rows.reduce((total, row) => total + row[key], 0)
  const totals = targetMeasures(
    {
      total_population: sum('total_population'),
      population_with_access: sum('population_with_access'),
      ops_area_sqm: sum('ops_area_sqm'),
      people_within_800m_outside: sum('people_within_800m_outside'),
    },
    target,
  )

  const subdistricts = rows.map((row) => ({
    subdistrict_code: row.subdistrict_code,
    subdistrict_name_en: row.subdistrict_name_en,
    subdistrict_name_th: row.subdistrict_name_th,
    district_code: row.district_code,
    district_name_en: row.district_name_en,
    district_name_th: row.district_name_th,
    label: priorityLabel(row.access_pct, row.share_ops_pct, median),
    ...targetMeasures(row, target),
  }))

  let name = { en: 'Bangkok', th: 'กรุงเทพมหานคร' }
  if (level === 'district') name = { en: rows[0].district_name_en, th: rows[0].district_name_th }
  if (level === 'subdistrict') name = { en: rows[0].subdistrict_name_en, th: rows[0].subdistrict_name_th }

  // Bangkok: the 50 districts with the same measures (sums first), for the district view.
  let districts: unknown[] = []
  let districtMedian: number | null = null
  if (level !== 'subdistrict') {
    const byDistrict = new Map<string, TargetDbRow[]>()
    for (const row of rows) byDistrict.set(row.district_code, [...(byDistrict.get(row.district_code) ?? []), row])
    const summed = [...byDistrict.values()].map((list) => {
      const add = (key: 'total_population' | 'population_with_access' | 'ops_area_sqm' | 'people_within_800m_outside') => list.reduce((t, r) => t + r[key], 0)
      return { first: list[0], figures: { total_population: add('total_population'), population_with_access: add('population_with_access'), ops_area_sqm: add('ops_area_sqm'), people_within_800m_outside: add('people_within_800m_outside') } }
    })
    if (level === 'bangkok') {
      const priority = await districtPriority(info.assessment_id)
      districtMedian = priority.median
      const label = new Map(priority.rows.map((r) => [r.district_code, r.label]))
      districts = summed
        .map(({ first, figures }) => ({
          district_code: first.district_code,
          district_name_en: first.district_name_en,
          district_name_th: first.district_name_th,
          label: label.get(first.district_code) ?? null,
          ...targetMeasures(figures, target),
        }))
        .sort((a, b) => a.district_code.localeCompare(b.district_code))
    }
  }

  let path: Record<string, unknown>
  if (level === 'bangkok') path = { available: false, reason: 'level' }
  else if (year !== RECOMMEND_YEAR) path = { available: false, reason: 'year' }
  else if (level === 'district') {
    const district = (await findDistrict(area))!
    const [priority, sites] = await Promise.all([districtPriority(info.assessment_id), districtSites(info.analysis_id, district.district_id)])
    const row = priority.rows.find((r) => r.district_code === area)!
    // The district's sites, in their order, by people gained inside the district.
    const steps = sites.map((x) => ({ rank: x.rank, people_gained: x.people_gained_district, subdistrict_access_after: x.district_access_after }))
    path = { available: true, label: row.label, sites: steps, ...pathToTarget(totals.access_pct, steps, target) }
  } else {
    const sites = await query<{ rank: number; people_gained: number; subdistrict_access_after: number }>(
      'dss targets path',
      `select rank, people_gained, subdistrict_access_after from spatial.dss_recommendations
        where analysis_id = $1 and scope = 'subdistrict' and scope_subdistrict_id = $2 order by rank`,
      [info.analysis_id, rows[0].subdistrict_id],
    )
    path = { available: true, label: subdistricts[0].label, sites, ...pathToTarget(totals.access_pct, sites, target) }
  }

  res.json({
    year,
    area: { code: area, level, name_en: name.en, name_th: name.th },
    target_pct: target,
    green_target_sqm_per_person: GREEN_BANGKOK_SQM_PER_PERSON,
    walk_m: WALK_800_M,
    criteria: { low_access_below_pct: LOW_ACCESS_BELOW_PCT, median_share_ops_pct: median },
    totals,
    path,
    subdistricts,
    districts,
    district_median_share_ops_pct: districtMedian,
  })
})

// --- DSS function 5: unserved people rising / what changed since last year ---
// Pre-computed by precompute/dss/access_change.py into spatial.dss_access_change;
// the alert rule is applied here, so the threshold can change without a re-run.

type ChangeDbRow = {
  subdistrict_code: string
  subdistrict_name_en: string
  subdistrict_name_th: string
  district_code: string
  district_name_en: string
  district_name_th: string
  total_population_prev: number
  total_population_now: number
  people_without_prev: number
  people_without_counterfactual: number
  people_without_now: number
  access_prev: number
  access_counterfactual: number
  access_now: number
  effect_ops: number
  effect_population: number
  effect_ops_people: number
  effect_population_people: number
}

const CHANGE_SQL = `
  select s.subdistrict_code, s.subdistrict_name_en, s.subdistrict_name_th,
         d.district_code, d.district_name_en, d.district_name_th,
         c.total_population_prev, c.total_population_now, c.people_without_prev, c.people_without_counterfactual,
         c.people_without_now, c.access_prev, c.access_counterfactual, c.access_now,
         c.effect_ops, c.effect_population, c.effect_ops_people, c.effect_population_people
    from spatial.dss_access_change c
    join spatial.subdistricts s on s.subdistrict_id = c.subdistrict_id
    join spatial.districts d on d.district_id = s.district_id
   where c.analysis_id = $1`

function changeRow(row: ChangeDbRow) {
  return { ...row, rise: unservedRise(row.people_without_prev, row.people_without_now), alert: isUnservedAlert(row.people_without_prev, row.people_without_now) }
}

function changeMeta(year: number, level: (typeof DSS_LEVELS)[number] = 'subdistrict') {
  return {
    year,
    level,
    previous_year: year > MIN_YEAR ? year - 1 : null,
    // Sub-districts alert at 500 people, districts at 1,000 (researcher-defined).
    threshold_people: level === 'district' ? DISTRICT_UNSERVED_RISE_ALERT : UNSERVED_RISE_ALERT,
    unknown_opening_year_note: year === UNKNOWN_OPENING_YEAR,
  }
}

async function requireChangeComputed(analysisId: number, year: number) {
  const [row] = await query<{ n: number }>('dss change check', 'select count(*)::int as n from spatial.dss_access_change where analysis_id = $1', [analysisId])
  if (!row || row.n === 0) throw new HttpError(500, `Access change not computed for ${year} (run precompute/dss/access_change.py)`)
}

/**
 * GET /api/dss/alerts?year= — signed in only.
 * Sub-districts whose people without access (whole people) rose by at least
 * threshold_people from the previous year, largest rise first, with the
 * inputs of the cause sentence. The first year has no previous year.
 */
dssRouter.get('/dss/alerts', requireAuth, async (req, res) => {
  const year = req.query.year === undefined ? DEFAULT_YEAR : parseInteger(req.query.year, 'year')
  const level = parseEnum(req.query.level, 'level', DSS_LEVELS, 'subdistrict')
  const info = await resolveYear(year)
  if (year <= MIN_YEAR) {
    res.json({ ...changeMeta(year, level), alerts: [] })
    return
  }
  await requireChangeComputed(info.analysis_id, year)
  if (level === 'district') {
    const alerts = (await districtChanges(info.analysis_id, null))
      .filter((row) => row.alert)
      .sort((a, b) => b.rise - a.rise || a.district_code.localeCompare(b.district_code))
    res.json({ ...changeMeta(year, level), alerts })
    return
  }
  const rows = await query<ChangeDbRow>('dss alerts', CHANGE_SQL, [info.analysis_id])
  const alerts = rows
    .map(changeRow)
    .filter((row) => row.alert)
    .sort((a, b) => b.rise - a.rise || a.subdistrict_code.localeCompare(b.subdistrict_code))
  res.json({ ...changeMeta(year), alerts })
})

/**
 * GET /api/dss/change?year=&subdistrict= — signed in only.
 * One sub-district's change from the previous year, split into the effect
 * of OPS changes and of population changes (points and people), and whether
 * it is alerted. change is null for the first year.
 */
dssRouter.get('/dss/change', requireAuth, async (req, res) => {
  const year = req.query.year === undefined ? DEFAULT_YEAR : parseInteger(req.query.year, 'year')
  if (req.query.district !== undefined && req.query.district !== '') {
    if (req.query.subdistrict !== undefined) throw badRequest('give either subdistrict or district, not both')
    const district = await requireDistrict(parseDistrictCode(req.query.district))
    const info = await resolveYear(year)
    if (year <= MIN_YEAR) {
      res.json({ ...changeMeta(year, 'district'), change: null })
      return
    }
    await requireChangeComputed(info.analysis_id, year)
    const [row] = await districtChanges(info.analysis_id, district.district_code)
    if (!row) throw new HttpError(500, `Data integrity: no access change for district ${district.district_code} in ${year}`)
    res.json({ ...changeMeta(year, 'district'), change: row })
    return
  }
  if (req.query.subdistrict === undefined || req.query.subdistrict === '') throw badRequest('subdistrict is required (or district)')
  const code = parseAreaCode(req.query.subdistrict, 'subdistrict')
  if (!/^\d{6}$/.test(code)) throw badRequest('subdistrict must be a 6-digit sub-district code')
  const info = await resolveYear(year)
  const [area] = await query<{ subdistrict_id: number }>('dss change area', 'select subdistrict_id from spatial.subdistricts where subdistrict_code = $1', [code])
  if (!area) throw new HttpError(404, `Unknown sub-district ${code}`)
  if (year <= MIN_YEAR) {
    res.json({ ...changeMeta(year), change: null })
    return
  }
  await requireChangeComputed(info.analysis_id, year)
  const [row] = await query<ChangeDbRow>('dss change', `${CHANGE_SQL} and c.subdistrict_id = $2`, [info.analysis_id, area.subdistrict_id])
  if (!row) throw new HttpError(500, `Data integrity: no access change for ${code} in ${year}`)
  res.json({ ...changeMeta(year), change: changeRow(row) })
})
