import { query } from './db.js'
import { changeFromSums, DISTRICT_UNSERVED_RISE_ALERT, isUnservedAlert, LOW_ACCESS_BELOW_PCT, priorityLabel, type PriorityLabel } from './dss.js'
import { HttpError } from './validate.js'

// The DSS functions at district level (50 districts). Every figure is the sum
// of the district's sub-districts first, then divided (never an average of
// percentages), so district values equal the /api/results district rows.
//   label: the same rule as sub-districts — access < 40% and share of OPS below
//          the median of the 50 districts in that year; each district also
//          carries how many of its sub-districts have each sub-district label
//          (sub-district rule: median of the 180 sub-districts).
//   alert: people without access (whole people) rose by >= 1,000.

export type District = { district_id: number; district_code: string; district_name_en: string; district_name_th: string }

export async function findDistrict(code: string): Promise<District | null> {
  const [row] = await query<District>(
    'district',
    'select district_id, district_code, district_name_en, district_name_th from spatial.districts where district_code = $1',
    [code],
  )
  return row ?? null
}

type SubdistrictLabelCounts = Record<PriorityLabel | 'none', number>

export type DistrictPriorityRow = {
  rank: number
  rank_by_access_pct: number
  district_code: string
  district_name_en: string
  district_name_th: string
  people_without_access: number
  total_population: number
  access_pct: number
  share_ops_pct: number
  label: PriorityLabel | null
  subdistrict_count: number
  subdistrict_labels: SubdistrictLabelCounts
}

const DISTRICT_PRIORITY_SQL = `
  with sd as (
    select s.district_id, ar.total_population, ar.population_with_access, ar.ops_area_sqm, ar.total_area_sqm, ar.access_pct, ar.share_ops_pct
      from spatial.assessment_results ar join spatial.subdistricts s on s.subdistrict_id = ar.subdistrict_id
     where ar.assessment_id = $1),
  sd_median as (select percentile_cont(0.5) within group (order by share_ops_pct) as med from sd),
  d as (
    select sd.district_id,
           sum(sd.total_population) as total_population,
           sum(sd.population_with_access) as population_with_access,
           sum(sd.ops_area_sqm) / nullif(sum(sd.total_area_sqm), 0) * 100 as share_ops_pct,
           count(*)::int as subdistrict_count,
           (count(*) filter (where sd.access_pct < ${LOW_ACCESS_BELOW_PCT} and sd.share_ops_pct < m.med))::int as few_ops,
           (count(*) filter (where sd.access_pct < ${LOW_ACCESS_BELOW_PCT} and sd.share_ops_pct >= m.med))::int as hard_to_reach,
           (count(*) filter (where sd.access_pct >= ${LOW_ACCESS_BELOW_PCT}))::int as none
      from sd cross join sd_median m group by sd.district_id)
  select row_number() over (order by d.total_population - d.population_with_access desc, dd.district_code)::int as rank,
         rank() over (order by d.population_with_access / d.total_population)::int as rank_by_access_pct,
         dd.district_code, dd.district_name_en, dd.district_name_th,
         d.total_population - d.population_with_access as people_without_access, d.total_population,
         d.population_with_access / nullif(d.total_population, 0) * 100 as access_pct, d.share_ops_pct,
         d.subdistrict_count, d.few_ops, d.hard_to_reach, d.none,
         (select percentile_cont(0.5) within group (order by share_ops_pct) from d) as median_share_ops_pct
    from d join spatial.districts dd on dd.district_id = d.district_id
   order by rank`

/** The 50 districts of the year, ranked by people without access, with the district label and their sub-districts' label counts. */
export async function districtPriority(assessmentId: number) {
  const rows = await query<
    Omit<DistrictPriorityRow, 'label' | 'subdistrict_labels'> & { few_ops: number; hard_to_reach: number; none: number; median_share_ops_pct: number }
  >('dss district priority', DISTRICT_PRIORITY_SQL, [assessmentId])
  if (rows.length === 0) throw new HttpError(500, 'Data integrity: no district results')
  const median = rows[0].median_share_ops_pct
  const labelled: DistrictPriorityRow[] = rows.map(({ few_ops, hard_to_reach, none, median_share_ops_pct: _m, ...r }) => ({
    ...r,
    label: priorityLabel(r.access_pct, r.share_ops_pct, median),
    subdistrict_labels: { few_ops, hard_to_reach, none },
  }))
  const labels: Record<PriorityLabel | 'none', { districts: number; people_without_access: number }> = {
    few_ops: { districts: 0, people_without_access: 0 },
    hard_to_reach: { districts: 0, people_without_access: 0 },
    none: { districts: 0, people_without_access: 0 },
  }
  for (const r of labelled) {
    labels[r.label ?? 'none'].districts += 1
    labels[r.label ?? 'none'].people_without_access += r.people_without_access
  }
  return { median, rows: labelled, labels }
}

// --- Gap Grid ------------------------------------------------------------------

const DISSOLVE_SIMPLIFY_M = 2
const SERVICE_AREA_SIMPLIFY_M = 5

type GapShapes = { type: 'FeatureCollection'; features: unknown[] }
const shapeCache = new Map<string, GapShapes>()

/** The district's Gap Grid cells dissolved by distance class and critical flag (at most 10 shapes; cached per year and district). */
async function dissolvedShapes(analysisId: number, districtId: number): Promise<GapShapes> {
  const key = `${analysisId}:${districtId}`
  const cached = shapeCache.get(key)
  if (cached) return cached
  const rows = await query<{ distance_class: number; is_critical: boolean; cells: number; population: number; geometry: unknown }>(
    'dss district gap shapes',
    `select g.distance_class, g.is_critical, count(*)::int as cells, sum(g.population) as population,
            ST_AsGeoJSON(ST_Transform(ST_SimplifyPreserveTopology(ST_Union(p.pop_grid_geom), ${DISSOLVE_SIMPLIFY_M}), 4326), 6)::json as geometry
       from spatial.dss_gap_grid g
       join spatial.subdistricts s on s.subdistrict_id = g.subdistrict_id
       join spatial.population_grids p on p.pop_grid_id = g.pop_grid_id
      where g.analysis_id = $1 and s.district_id = $2
      group by g.distance_class, g.is_critical
      order by g.distance_class, g.is_critical`,
    [analysisId, districtId],
  )
  const shapes: GapShapes = {
    type: 'FeatureCollection',
    features: rows.map((r) => ({ type: 'Feature', geometry: r.geometry, properties: { class: r.distance_class, critical: r.is_critical, cells: r.cells, population: r.population } })),
  }
  shapeCache.set(key, shapes)
  return shapes
}

/** Tests: start with an empty cache. */
export function clearDistrictGapCache(): void {
  shapeCache.clear()
}

export async function districtGapGrid(analysisId: number, assessmentId: number, district: District) {
  const [[area], classRows, shapes] = await Promise.all([
    query<{ total_population: number; population_with_access: number; service_area: unknown }>(
      'dss district gap area',
      `select sum(ar.total_population) as total_population, sum(ar.population_with_access) as population_with_access,
              ST_AsGeoJSON(ST_Transform(ST_SimplifyPreserveTopology(ST_Union(ar.result_geom), ${SERVICE_AREA_SIMPLIFY_M}), 4326), 6)::json as service_area
         from spatial.assessment_results ar join spatial.subdistricts s on s.subdistrict_id = ar.subdistrict_id
        where ar.assessment_id = $1 and s.district_id = $2`,
      [assessmentId, district.district_id],
    ),
    query<{ distance_class: number; cells: number; population: number; critical_cells: number; critical_population: number }>(
      'dss district gap classes',
      `select g.distance_class, count(*)::int as cells, sum(g.population) as population,
              (count(*) filter (where g.is_critical))::int as critical_cells, coalesce(sum(g.population) filter (where g.is_critical), 0) as critical_population
         from spatial.dss_gap_grid g join spatial.subdistricts s on s.subdistrict_id = g.subdistrict_id
        where g.analysis_id = $1 and s.district_id = $2
        group by g.distance_class`,
      [analysisId, district.district_id],
    ),
    dissolvedShapes(analysisId, district.district_id),
  ])
  return { area, classRows, shapes }
}

// --- Recommended sites ------------------------------------------------------------

export type DistrictSiteRow = {
  rank: number
  subdistrict_code: string
  subdistrict_name_en: string
  subdistrict_name_th: string
  lon: number
  lat: number
  snap_m: number
  people_gained: number
  people_gained_district: number
  district_access_before: number
  district_access_after: number
  bangkok_access_before: number
  bangkok_access_after: number
  share_before: number
  share_after: number
  assumed_area_sqm: number
  method: string
  service_area: unknown
}

export async function districtSites(analysisId: number, districtId: number): Promise<DistrictSiteRow[]> {
  return query<DistrictSiteRow>(
    'dss district recommendations',
    `select r.rank, s.subdistrict_code, s.subdistrict_name_en, s.subdistrict_name_th,
            ST_X(ST_Transform(r.site_geom, 4326)) as lon, ST_Y(ST_Transform(r.site_geom, 4326)) as lat, r.snap_m,
            r.people_gained, r.people_gained_district, r.district_access_before, r.district_access_after,
            r.bangkok_access_before, r.bangkok_access_after, r.share_before, r.share_after, r.assumed_area_sqm, r.method,
            ST_AsGeoJSON(ST_Transform(ST_SimplifyPreserveTopology(r.service_area_geom, 2), 4326), 6)::json as service_area
       from spatial.dss_district_recommendations r join spatial.subdistricts s on s.subdistrict_id = r.subdistrict_id
      where r.analysis_id = $1 and r.district_id = $2
      order by r.rank`,
    [analysisId, districtId],
  )
}

export async function districtRecommendationsComputed(analysisId: number): Promise<boolean> {
  const [row] = await query<{ ok: boolean }>(
    'dss district recommendations check',
    `select to_regclass('spatial.dss_district_recommendations') is not null
            and exists (select 1 from spatial.dss_district_recommendations where analysis_id = $1) as ok`,
    [analysisId],
  ).catch(() => [{ ok: false }])
  return Boolean(row?.ok)
}

// --- What changed since last year / alerts ---------------------------------------

const DISTRICT_CHANGE_SQL = `
  select d.district_code, d.district_name_en, d.district_name_th, count(*)::int as n,
         sum(c.total_population_prev) as tp, sum(c.total_population_now) as tn,
         sum(c.people_without_prev) as wp, sum(c.people_without_counterfactual) as wc, sum(c.people_without_now) as wn
    from spatial.dss_access_change c
    join spatial.subdistricts s on s.subdistrict_id = c.subdistrict_id
    join spatial.districts d on d.district_id = s.district_id
   where c.analysis_id = $1 and ($2::text is null or d.district_code = $2)
   group by d.district_id, d.district_code, d.district_name_en, d.district_name_th
   order by d.district_code`

/**
 * Each district's change from the previous year, in the shape of a
 * /api/dss/change row (code and name in both the sub-district and the
 * district fields, level 'district'), with the district alert (>= 1,000).
 */
export async function districtChanges(analysisId: number, districtCode: string | null) {
  const rows = await query<{ district_code: string; district_name_en: string; district_name_th: string; n: number; tp: number; tn: number; wp: number; wc: number; wn: number }>(
    'dss district change',
    DISTRICT_CHANGE_SQL,
    [analysisId, districtCode],
  )
  return rows.map((r) => ({
    level: 'district' as const,
    subdistrict_code: r.district_code,
    subdistrict_name_en: r.district_name_en,
    subdistrict_name_th: r.district_name_th,
    district_code: r.district_code,
    district_name_en: r.district_name_en,
    district_name_th: r.district_name_th,
    ...changeFromSums(r),
    alert: isUnservedAlert(r.wp, r.wn, DISTRICT_UNSERVED_RISE_ALERT),
  }))
}
