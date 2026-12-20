import { Router } from 'express'
import { requireAuth } from '../auth.js'
import { query } from '../db.js'
import { LOW_ACCESS_BELOW_PCT, priorityLabel, type PriorityLabel } from '../dss.js'
import { badRequest, HttpError, parseAreaCode, parseInteger } from '../validate.js'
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
