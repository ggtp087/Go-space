import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { pool } from '../src/db.js'
import { signedSessionCookie } from './helpers.js'

// Read-only checks of the pre-computed gap grid (precompute/dss/gap_grid.py)
// and of GET /api/dss/gap-grid. No account is created.

const app = createApp()
let cookie = ''

beforeAll(async () => {
  cookie = await signedSessionCookie()
})

afterAll(async () => {
  await pool.end()
})

describe('stored gap grid (spatial.dss_gap_grid)', () => {
  it('has results and a P75 for every year 2017-2025', async () => {
    const { rows } = await pool.query<{ year: number; cells: number; p75: number }>(
      `select an.analysis_year as year, count(g.*)::int as cells, max(t.p75_population) as p75
         from spatial.analysis an
         join spatial.dss_gap_thresholds t on t.analysis_id = an.analysis_id
         left join spatial.dss_gap_grid g on g.analysis_id = an.analysis_id
        group by an.analysis_year order by 1`,
    )
    expect(rows.map((r) => r.year)).toEqual([2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025])
    for (const r of rows) {
      expect(r.cells).toBeGreaterThan(150_000)
      expect(r.p75).toBeGreaterThan(0)
    }
  })

  it('adds up to total_population - population_with_access for Bangkok, every year (and every sub-district)', async () => {
    const { rows } = await pool.query<{ year: number; grid: number; assessment: number; max_subdistrict_diff: number }>(
      `with a as (
         select an.analysis_id, an.analysis_year, ar.subdistrict_id, ar.total_population - ar.population_with_access as unserved
           from spatial.assessment_results ar
           join spatial.assessments s on s.assessment_id = ar.assessment_id
           join spatial.analysis an on an.analysis_id = s.analysis_id
          where an.analysis_year between 2017 and 2025),
       g as (select analysis_id, subdistrict_id, sum(population) as people from spatial.dss_gap_grid group by 1, 2)
       select a.analysis_year as year, sum(coalesce(g.people, 0)) as grid, sum(a.unserved)::float8 as assessment,
              max(abs(coalesce(g.people, 0) - a.unserved))::float8 as max_subdistrict_diff
         from a left join g using (analysis_id, subdistrict_id)
        group by 1 order by 1`,
    )
    expect(rows).toHaveLength(9)
    for (const r of rows) {
      expect(Math.abs(r.grid - r.assessment)).toBeLessThan(0.5)
      expect(r.max_subdistrict_diff).toBeLessThan(0.01)
    }
  })

  it('stores classes that follow the distance (upper bound included)', async () => {
    const { rows } = await pool.query<{ class: number; min: number; max: number }>(
      'select distance_class as class, min(distance_m) as min, max(distance_m) as max from spatial.dss_gap_grid group by 1 order by 1',
    )
    const uppers = [600, 800, 1200, 2000, Infinity]
    expect(rows.map((r) => r.class)).toEqual([1, 2, 3, 4, 5])
    for (const r of rows) {
      expect(r.max).toBeLessThanOrEqual(uppers[r.class - 1])
      if (r.class > 1) expect(r.min).toBeGreaterThan(uppers[r.class - 2])
    }
  })

  it('marks exactly the cells > 1,200 m with population >= the year P75 as critical', async () => {
    const { rows } = await pool.query<{ wrong: number; critical: number; stored_count_mismatch: number }>(
      `select count(*) filter (where g.is_critical <> (g.distance_class >= 4 and g.population > 0 and g.population >= t.p75_population))::int as wrong,
              count(*) filter (where g.is_critical)::int as critical,
              (select count(*) from spatial.dss_gap_thresholds t2
                where t2.critical_cell_count <> (select count(*) from spatial.dss_gap_grid g2 where g2.analysis_id = t2.analysis_id and g2.is_critical))::int
                as stored_count_mismatch
         from spatial.dss_gap_grid g join spatial.dss_gap_thresholds t using (analysis_id)`,
    )
    expect(rows[0].wrong).toBe(0)
    expect(rows[0].critical).toBeGreaterThan(0)
    expect(rows[0].stored_count_mismatch).toBe(0)
  })
})

describe('GET /api/dss/gap-grid', () => {
  it('requires a signed-in session', async () => {
    const res = await request(app).get('/api/dss/gap-grid?year=2025&subdistrict=100508')
    expect(res.status).toBe(401)
  })

  it.each([
    ['year=2025', 'subdistrict is required'],
    ['year=2025&subdistrict=1005', 'subdistrict must be a 6-digit sub-district code'],
    ['year=2025&subdistrict=abc', 'subdistrict must be'],
    ['year=2030&subdistrict=100508', 'year must be between'],
    ['year=2025&subdistrict=100508&subdistrict=100509', 'subdistrict must be given once'],
  ])('rejects %s with 400', async (qs, message) => {
    const res = await request(app).get(`/api/dss/gap-grid?${qs}`).set('Cookie', cookie)
    expect(res.status).toBe(400)
    expect(res.body.error).toContain(message)
  })

  it('returns 404 for an unknown sub-district', async () => {
    const res = await request(app).get('/api/dss/gap-grid?year=2025&subdistrict=109999').set('Cookie', cookie)
    expect(res.status).toBe(404)
  })

  it('returns the cells in EPSG:4326 with people per class that add up to the assessment', async () => {
    const res = await request(app).get('/api/dss/gap-grid?year=2025&subdistrict=100508').set('Cookie', cookie)
    expect(res.status).toBe(200)
    const body = res.body
    expect(body.subdistrict).toMatchObject({ code: '100508', name_en: 'Tha Raeng' })
    expect(body.classes.map((c: { class: number }) => c.class)).toEqual([1, 2, 3, 4, 5])
    expect(Math.abs(body.people_outside - body.subdistrict.people_without_access)).toBeLessThan(0.01)
    expect(body.threshold.p75_population).toBeGreaterThan(0)
    expect(body.cells.features.length).toBe(body.classes.reduce((n: number, c: { cells: number }) => n + c.cells, 0))
    const [lon, lat] = body.cells.features[0].geometry.coordinates[0][0]
    expect(lon).toBeGreaterThan(100)
    expect(lon).toBeLessThan(101.5)
    expect(lat).toBeGreaterThan(13)
    expect(lat).toBeLessThan(14.5)
    const critical = body.cells.features.filter((f: { properties: { critical: boolean } }) => f.properties.critical)
    for (const f of critical) {
      expect(f.properties.class).toBeGreaterThanOrEqual(4)
      expect(f.properties.population).toBeGreaterThanOrEqual(body.threshold.p75_population)
    }
    expect(body.service_area?.type).toMatch(/Polygon/)
  })
})
