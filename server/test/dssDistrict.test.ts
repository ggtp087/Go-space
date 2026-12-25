import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { appPool, pool } from '../src/db.js'
import { DISTRICT_UNSERVED_RISE_ALERT } from '../src/dss.js'
import { clearDistrictGapCache } from '../src/dssDistrict.js'
import { signedSessionCookie } from './helpers.js'

// The DSS functions at district level (v0.25): read-only checks against the
// database and the API. No account is created.

const app = createApp()
let cookie = ''
const get = (url: string) => request(app).get(url).set('Cookie', cookie)

beforeAll(async () => {
  cookie = await signedSessionCookie()
})

afterAll(async () => {
  await pool.end()
  await appPool.end()
})

describe('priority, level=district', () => {
  it('ranks the 50 districts with values equal to the /api/results district rows (2017-2025)', async () => {
    for (const year of [2017, 2021, 2025]) {
      const [priority, results] = await Promise.all([get(`/api/dss/priority?year=${year}&level=district`), get(`/api/results?year=${year}&level=district`)])
      expect(priority.status).toBe(200)
      expect(priority.body.rows).toHaveLength(50)
      const truth = new Map(results.body.rows.map((r: { id: string }) => [r.id, r]))
      for (const row of priority.body.rows) {
        const t = truth.get(row.district_code) as { access_pct: number; share_ops_pct: number; total_population: number; population_with_access: number }
        expect(row.access_pct).toBeCloseTo(t.access_pct, 9)
        expect(row.share_ops_pct).toBeCloseTo(t.share_ops_pct, 9)
        expect(row.people_without_access).toBeCloseTo(t.total_population - t.population_with_access, 6)
      }
      const people = priority.body.rows.map((r: { people_without_access: number }) => r.people_without_access)
      expect(people).toEqual([...people].sort((a, b) => b - a))
    }
  })

  it('labels with the median of the 50 districts: 2017 19/13/18, 2025 18/12/20 (Few OPS / hard to reach / none)', async () => {
    for (const [year, counts] of [
      [2017, [19, 13, 18]],
      [2025, [18, 12, 20]],
    ] as const) {
      const res = await get(`/api/dss/priority?year=${year}&level=district`)
      const { labels } = res.body
      expect([labels.few_ops.districts, labels.hard_to_reach.districts, labels.none.districts]).toEqual(counts)
    }
  })

  it("counts each district's sub-district labels exactly as the sub-district list labels them", async () => {
    const [districts, subdistricts] = await Promise.all([get('/api/dss/priority?year=2025&level=district'), get('/api/dss/priority?year=2025')])
    for (const row of districts.body.rows) {
      const own = subdistricts.body.rows.filter((r: { district_code: string }) => r.district_code === row.district_code)
      const count = (label: string | null) => own.filter((r: { label: string | null }) => r.label === label).length
      expect(row.subdistrict_labels).toEqual({ few_ops: count('few_ops'), hard_to_reach: count('hard_to_reach'), none: count(null) })
      expect(row.subdistrict_count).toBe(own.length)
    }
  })

  it('#1 in 2025 is Khlong Sam Wa (190,627 people without access, 11.1%, Few OPS)', async () => {
    const res = await get('/api/dss/priority?year=2025&level=district')
    expect(res.body.rows[0]).toMatchObject({ rank: 1, district_code: '1046', district_name_en: 'Khlong Sam Wa', label: 'few_ops' })
    expect(Math.round(res.body.rows[0].people_without_access)).toBe(190_627)
    expect(res.body.rows[0].access_pct).toBeCloseTo(11.1, 1)
  })

  it('keeps the Bangkok figures and the sub-district list unchanged', async () => {
    const [sub, dist] = await Promise.all([get('/api/dss/priority?year=2025'), get('/api/dss/priority?year=2025&level=district')])
    expect(sub.body.rows).toHaveLength(180)
    expect(sub.body.level).toBe('subdistrict')
    expect(dist.body.bangkok).toEqual(sub.body.bangkok)
    expect(Math.round(sub.body.bangkok.people_without_access)).toBe(3_651_347)
  })

  it('rejects a bad level and a district filter with level=district', async () => {
    expect((await get('/api/dss/priority?level=city')).status).toBe(400)
    expect((await get('/api/dss/priority?level=district&district=1026')).status).toBe(400)
  })
})

describe('Gap Grid, district', () => {
  it('for all 50 districts (2025): people per class add up to people without access; at most 10 dissolved shapes', async () => {
    clearDistrictGapCache()
    const results = await get('/api/results?year=2025&level=district')
    let worst = 0
    for (const r of results.body.rows as { id: string; total_population: number; population_with_access: number }[]) {
      const res = await get(`/api/dss/gap-grid?year=2025&district=${r.id}`)
      expect(res.status).toBe(200)
      worst = Math.max(worst, Math.abs(res.body.people_outside - (r.total_population - r.population_with_access)))
      expect(res.body.shapes.features.length).toBeLessThanOrEqual(10)
      expect(res.body.critical_population).toBeCloseTo(res.body.classes.reduce((n: number, c: { critical_population: number }) => n + c.critical_population, 0), 6)
    }
    expect(worst).toBeLessThan(1e-4)
  }, 120_000)

  it('Nong Chok (22,538 cells): 7 shapes and a small payload', async () => {
    const res = await get('/api/dss/gap-grid?year=2025&district=1003')
    expect(res.body.shapes.features).toHaveLength(7)
    expect(res.body.classes.reduce((n: number, c: { cells: number }) => n + c.cells, 0)).toBe(22_538)
    expect(JSON.stringify(res.body).length).toBeLessThan(1_000_000)
  })

  it('validates the parameters', async () => {
    expect((await get('/api/dss/gap-grid?year=2025&district=1003&subdistrict=100101')).status).toBe(400)
    expect((await get('/api/dss/gap-grid?year=2025&district=10031')).status).toBe(400)
    expect((await get('/api/dss/gap-grid?year=2025&district=1099')).status).toBe(404)
  })
})

describe('recommended sites, scope=district (2025)', () => {
  it('stores 230 sites in 46 districts; inside the district <= everyone reached; cumulative and greedy by the people inside', async () => {
    const { rows } = await pool.query<{ n: number; districts: number; inside_gt_all: number; broken: number; increases: number }>(
      `select (select count(*)::int from spatial.dss_district_recommendations) as n,
              (select count(distinct district_id)::int from spatial.dss_district_recommendations) as districts,
              (select count(*)::int from spatial.dss_district_recommendations where people_gained_district > people_gained + 1e-9) as inside_gt_all,
              (select count(*)::int from spatial.dss_district_recommendations a join spatial.dss_district_recommendations b
                  on b.district_id = a.district_id and b.rank = a.rank - 1 where abs(a.district_access_before - b.district_access_after) > 1e-9) as broken,
              (select count(*)::int from spatial.dss_district_recommendations a join spatial.dss_district_recommendations b
                  on b.district_id = a.district_id and b.rank = a.rank - 1 where a.people_gained_district > b.people_gained_district + 1e-6) as increases`,
    )
    expect(rows[0]).toEqual({ n: 230, districts: 46, inside_gt_all: 0, broken: 0, increases: 0 })
  })

  it('never counts more people inside a district than it has without access (no double counting)', async () => {
    const { rows } = await pool.query<{ over: number }>(
      `with g as (select district_id, sum(people_gained_district) gained from spatial.dss_district_recommendations group by 1),
            w as (select s.district_id, sum(ar.total_population - ar.population_with_access) wo
                    from spatial.assessment_results ar join spatial.assessments a using (assessment_id) join spatial.analysis an using (analysis_id)
                    join spatial.subdistricts s using (subdistrict_id) where an.analysis_year = 2025 group by 1)
       select count(*) filter (where g.gained > w.wo)::int as over from g join w using (district_id)`,
    )
    expect(rows[0].over).toBe(0)
  })

  it("the API gives a district's top 5: Khlong Sam Wa #1 in Bang Chan, +3,945 people", async () => {
    const res = await get('/api/dss/recommendations?scope=district&district=1046')
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ year: 2025, scope: 'district', district: { code: '1046', label: 'few_ops' } })
    expect(res.body.sites).toHaveLength(5)
    expect(res.body.sites[0]).toMatchObject({ rank: 1, subdistrict: { name_en: 'Bang Chan' } })
    expect(Math.round(res.body.sites[0].people_gained_district)).toBe(3945)
    expect(res.body.service_areas.features).toHaveLength(5)
  })

  it('a district without critical cells has no sites', async () => {
    const { rows } = await pool.query<{ code: string }>(
      `select d.district_code as code from spatial.districts d where not exists (select 1 from spatial.dss_district_recommendations r where r.district_id = d.district_id) order by 1 limit 1`,
    )
    const res = await get(`/api/dss/recommendations?scope=district&district=${rows[0].code}`)
    expect(res.body).toMatchObject({ critical_cells: 0, sites: [] })
  })

  it('validates the parameters and leaves the citywide list alone', async () => {
    expect((await get('/api/dss/recommendations?scope=district')).status).toBe(400)
    expect((await get('/api/dss/recommendations?scope=district&district=1046&subdistrict=104601')).status).toBe(400)
    expect((await get('/api/dss/recommendations?scope=citywide&district=1046')).status).toBe(400)
    expect((await get('/api/dss/recommendations?scope=district&district=1099')).status).toBe(404)
    expect((await get('/api/dss/recommendations')).body.sites).toHaveLength(20)
  })
})

describe('targets, district', () => {
  it('gives a district its path to the target through its own sites (2025), by people inside the district', async () => {
    const [targets, sites] = await Promise.all([get('/api/dss/targets?year=2025&area=1026'), get('/api/dss/recommendations?scope=district&district=1026')])
    expect(targets.body.path).toMatchObject({ available: true, reached: true, sites_needed: 1 }) // Din Daeng 49.6% -> 56.8% with its first site
    expect(targets.body.path.sites[0].people_gained).toBeCloseTo(sites.body.sites[0].people_gained_district, 6)
    expect((await get('/api/dss/targets?year=2024&area=1026')).body.path).toEqual({ available: false, reason: 'year' })
  })

  it('Bangkok stays 991,557 people needed; the 50 districts need 1,104,373 together', async () => {
    const res = await get('/api/dss/targets?year=2025&area=bangkok')
    expect(Math.round(res.body.totals.people_needed)).toBe(991_557)
    expect(res.body.path).toEqual({ available: false, reason: 'level' })
    expect(res.body.districts).toHaveLength(50)
    const sum = res.body.districts.reduce((n: number, d: { people_needed: number }) => n + d.people_needed, 0)
    expect(Math.round(sum)).toBe(1_104_373)
    expect(res.body.districts.filter((d: { people_needed: number }) => d.people_needed > 0)).toHaveLength(37)
  })
})

describe('alerts and what changed, district (threshold 1,000)', () => {
  it('alert counts per year 2018-2025: 6, 7, 2, 1, 1, 3, 4, 1; 2025 = Nong Chok +2,441', async () => {
    const counts: number[] = []
    for (let year = 2018; year <= 2025; year++) {
      const res = await get(`/api/dss/alerts?year=${year}&level=district`)
      expect(res.body).toMatchObject({ year, level: 'district', threshold_people: DISTRICT_UNSERVED_RISE_ALERT })
      for (const a of res.body.alerts) expect(a.rise).toBeGreaterThanOrEqual(1000)
      counts.push(res.body.alerts.length)
    }
    expect(counts).toEqual([6, 7, 2, 1, 1, 3, 4, 1])
    const latest = await get('/api/dss/alerts?year=2025&level=district')
    expect(latest.body.alerts[0]).toMatchObject({ district_code: '1003', district_name_en: 'Nong Chok', rise: 2441, level: 'district' })
    expect(Math.round(latest.body.alerts[0].effect_ops_people)).toBe(0)
  })

  it('the district split adds up and equals the report aggregates; 2017 has none; the sub-district alerts stay at 500', async () => {
    const [change, agg] = await Promise.all([get('/api/dss/change?year=2022&district=1046'), get('/api/reports/aggregates?area=1046&year=2022')])
    const c = change.body.change
    expect(c.effect_ops + c.effect_population).toBeCloseTo(c.access_now - c.access_prev, 9)
    expect(c.effect_ops_people + c.effect_population_people).toBeCloseTo(c.people_without_now - c.people_without_prev, 6)
    expect(c.access_now).toBeCloseTo(agg.body.change.access_now, 9)
    expect(c.rise).toBe(agg.body.change.rise)
    expect((await get('/api/dss/change?year=2017&district=1046')).body).toMatchObject({ change: null, level: 'district' })
    expect((await get('/api/dss/alerts?year=2018')).body).toMatchObject({ level: 'subdistrict', threshold_people: 500 })
    expect((await get('/api/dss/change?year=2022&district=1046&subdistrict=104601')).status).toBe(400)
    expect((await get('/api/dss/change?year=2022&district=1099')).status).toBe(404)
  })
})
