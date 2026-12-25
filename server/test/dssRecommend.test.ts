import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { pool } from '../src/db.js'
import { signedSessionCookie } from './helpers.js'

// Read-only checks of the pre-computed recommendations
// (precompute/dss/recommend.py) and of GET /api/dss/recommendations.
// No account is created.

const app = createApp()
let cookie = ''
let analysisId = 0

type StoredRow = {
  scope: 'citywide' | 'subdistrict'
  scope_subdistrict_id: number | null
  rank: number
  subdistrict_id: number
  people_gained: number
  people_gained_subdistrict: number
  subdistrict_access_before: number
  subdistrict_access_after: number
  bangkok_access_before: number
  bangkok_access_after: number
  share_before: number
  share_after: number
  assumed_area_sqm: number
  site_in_area: boolean
}

let stored: StoredRow[] = []
const lists = new Map<string, StoredRow[]>()

beforeAll(async () => {
  cookie = await signedSessionCookie()
  const analysis = await pool.query<{ analysis_id: number }>('select analysis_id from spatial.analysis where analysis_year = 2025')
  analysisId = analysis.rows[0].analysis_id
  const result = await pool.query<StoredRow>(
    `select scope, scope_subdistrict_id, rank, subdistrict_id, people_gained, people_gained_subdistrict,
            subdistrict_access_before, subdistrict_access_after, bangkok_access_before, bangkok_access_after,
            share_before, share_after, assumed_area_sqm, st_intersects(site_geom, service_area_geom) as site_in_area
       from spatial.dss_recommendations where analysis_id = $1 order by scope, scope_subdistrict_id, rank`,
    [analysisId],
  )
  stored = result.rows
  for (const row of stored) {
    const key = `${row.scope}:${row.scope_subdistrict_id}`
    lists.set(key, [...(lists.get(key) ?? []), row])
  }
})

afterAll(async () => {
  await pool.end()
})

describe('stored recommendations (spatial.dss_recommendations)', () => {
  it('has only 2025 rows: a citywide top 20 and up to 5 per sub-district with critical cells', async () => {
    const { rows: years } = await pool.query<{ n: number }>('select count(distinct analysis_id)::int as n from spatial.dss_recommendations')
    expect(years[0].n).toBe(1)
    expect(lists.get('citywide:null')).toHaveLength(20)
    const { rows: withCritical } = await pool.query<{ subdistrict_id: number }>(
      'select distinct subdistrict_id from spatial.dss_gap_grid where analysis_id = $1 and is_critical order by 1',
      [analysisId],
    )
    const listed = [...new Set(stored.filter((r) => r.scope === 'subdistrict').map((r) => r.scope_subdistrict_id))].sort((a, b) => a! - b!)
    expect(listed).toEqual(withCritical.map((r) => r.subdistrict_id))
    for (const [key, rows] of lists) {
      expect(rows.map((r) => r.rank)).toEqual(rows.map((_, i) => i + 1))
      if (key !== 'citywide:null') {
        expect(rows.length).toBeLessThanOrEqual(5)
        for (const r of rows) expect(r.subdistrict_id).toBe(r.scope_subdistrict_id)
      }
    }
  })

  it('stores the assumed size: the median 15-minute park open by 2025', async () => {
    const { rows } = await pool.query<{ median: number }>(
      'select round(percentile_cont(0.5) within group (order by ops_area_sqm)::numeric, 1)::float8 as median from spatial.open_public_spaces where ops_type_id = 2 and opened_year <= 2025',
    )
    expect(rows[0].median).toBeCloseTo(1110.2, 6)
    for (const r of stored) expect(r.assumed_area_sqm).toBe(rows[0].median)
  })

  it('keeps the greedy order and cumulative figures within every list', async () => {
    const { rows: base } = await pool.query<{ total: number; with_access: number }>(
      'select sum(total_population)::float8 as total, sum(population_with_access)::float8 as with_access from spatial.assessment_results ar join spatial.assessments a using (assessment_id) where a.analysis_id = $1',
      [analysisId],
    )
    const { total, with_access } = base[0]
    for (const rows of lists.values()) {
      expect(rows[0].bangkok_access_before).toBeCloseTo((with_access / total) * 100, 9)
      rows.forEach((r, i) => {
        expect(r.site_in_area).toBe(true)
        expect(r.people_gained).toBeGreaterThan(0)
        expect(r.people_gained_subdistrict).toBeLessThanOrEqual(r.people_gained + 1e-9)
        expect(r.bangkok_access_after - r.bangkok_access_before).toBeCloseTo((r.people_gained / total) * 100, 9)
        expect(r.share_after).toBeGreaterThan(r.share_before)
        if (i > 0) {
          const prev = rows[i - 1]
          expect(r.people_gained).toBeLessThanOrEqual(prev.people_gained + 1e-6) // greedy gains never grow
          expect(r.bangkok_access_before).toBeCloseTo(prev.bangkok_access_after, 9)
          if (r.subdistrict_id === prev.subdistrict_id) {
            expect(r.subdistrict_access_before).toBeCloseTo(prev.subdistrict_access_after, 9)
            expect(r.share_before).toBeCloseTo(prev.share_after, 9)
          }
        }
      })
    }
  })

  it('counts nobody twice: the citywide gains add up to the uncovered people inside the union of the 20 service areas', async () => {
    const { rows } = await pool.query<{ union_people: number; gained: number; without_access: number }>(
      `with u as (select st_union(service_area_geom) as g, sum(people_gained) as gained
                    from spatial.dss_recommendations where analysis_id = $1 and scope = 'citywide')
       select (select sum(coalesce(p.adjusted_population, 0) / st_area(p.pop_grid_geom)
                      * st_area(st_intersection(st_difference(st_intersection(p.pop_grid_geom, sd.subdistrict_geom),
                                                              coalesce(r.result_geom, 'POLYGON EMPTY'::geometry)), u.g)))
                 from spatial.dss_gap_grid g
                 join spatial.assessments a on a.analysis_id = g.analysis_id
                 join spatial.assessment_results r on r.assessment_id = a.assessment_id and r.subdistrict_id = g.subdistrict_id
                 join spatial.population_grids p on p.pop_grid_id = g.pop_grid_id
                 join spatial.subdistricts sd on sd.subdistrict_id = g.subdistrict_id
                where g.analysis_id = $1 and st_intersects(p.pop_grid_geom, u.g))::float8 as union_people,
              u.gained::float8 as gained,
              (select sum(population) from spatial.dss_gap_grid where analysis_id = $1)::float8 as without_access
         from u`,
      [analysisId],
    )
    const { union_people, gained, without_access } = rows[0]
    expect(Math.abs(union_people - gained)).toBeLessThan(0.5)
    expect(gained).toBeLessThanOrEqual(without_access)
  })
})

describe('GET /api/dss/recommendations', () => {
  it('requires a signed-in session', async () => {
    const res = await request(app).get('/api/dss/recommendations?scope=citywide')
    expect(res.status).toBe(401)
  })

  it.each([
    ['scope=town', 'scope must be one of'],
    ['scope=district', 'district is required when scope=district'],
    ['scope=subdistrict', 'subdistrict is required'],
    ['scope=subdistrict&subdistrict=1005', 'subdistrict must be a 6-digit sub-district code'],
    ['scope=subdistrict&subdistrict=abc', 'subdistrict must be'],
    ['scope=citywide&subdistrict=100508', 'subdistrict is only used with scope=subdistrict'],
    ['scope=subdistrict&subdistrict=100508&subdistrict=100509', 'subdistrict must be given once'],
  ])('rejects %s with 400', async (qs, message) => {
    const res = await request(app).get(`/api/dss/recommendations?${qs}`).set('Cookie', cookie)
    expect(res.status).toBe(400)
    expect(res.body.error).toContain(message)
  })

  it('returns 404 for an unknown sub-district', async () => {
    const res = await request(app).get('/api/dss/recommendations?scope=subdistrict&subdistrict=109999').set('Cookie', cookie)
    expect(res.status).toBe(404)
  })

  it('returns the citywide top 20 (the default scope) with labels, points and service areas', async () => {
    const res = await request(app).get('/api/dss/recommendations').set('Cookie', cookie)
    expect(res.status).toBe(200)
    const body = res.body
    expect(body).toMatchObject({ year: 2025, scope: 'citywide', subdistrict: null })
    expect(body.assumed_area_sqm).toBeCloseTo(1110.2, 6)
    expect(body.critical_cells).toBeGreaterThan(0)
    expect(body.sites.map((s: { rank: number }) => s.rank)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    expect(body.service_areas.features).toHaveLength(20)
    for (const site of body.sites) {
      expect([null, 'few_ops', 'hard_to_reach']).toContain(site.subdistrict.label)
      if (site.subdistrict.access_pct >= 40) expect(site.subdistrict.label).toBeNull()
      const [lon, lat] = site.point
      expect(lon).toBeGreaterThan(100)
      expect(lon).toBeLessThan(101.5)
      expect(lat).toBeGreaterThan(13)
      expect(lat).toBeLessThan(14.5)
    }
    expect(body.service_areas.features[0].geometry.type).toMatch(/Polygon/)
  })

  it("returns one sub-district's list, and an empty list where there are no critical cells", async () => {
    const { rows } = await pool.query<{ with_code: string; without_code: string }>(
      `select (select s.subdistrict_code from spatial.dss_recommendations r join spatial.subdistricts s on s.subdistrict_id = r.scope_subdistrict_id
                where r.scope = 'subdistrict' order by s.subdistrict_code limit 1) as with_code,
              (select s.subdistrict_code from spatial.subdistricts s
                where not exists (select 1 from spatial.dss_gap_grid g where g.analysis_id = $1 and g.subdistrict_id = s.subdistrict_id and g.is_critical)
                order by s.subdistrict_code limit 1) as without_code`,
      [analysisId],
    )
    const withSites = await request(app).get(`/api/dss/recommendations?scope=subdistrict&subdistrict=${rows[0].with_code}`).set('Cookie', cookie)
    expect(withSites.status).toBe(200)
    expect(withSites.body.subdistrict.code).toBe(rows[0].with_code)
    expect(withSites.body.critical_cells).toBeGreaterThan(0)
    expect(withSites.body.sites.length).toBeGreaterThan(0)
    expect(withSites.body.sites.length).toBeLessThanOrEqual(5)
    for (const site of withSites.body.sites) expect(site.subdistrict.code).toBe(rows[0].with_code)

    const empty = await request(app).get(`/api/dss/recommendations?scope=subdistrict&subdistrict=${rows[0].without_code}`).set('Cookie', cookie)
    expect(empty.status).toBe(200)
    expect(empty.body).toMatchObject({ critical_cells: 0, sites: [] })
  })
})
