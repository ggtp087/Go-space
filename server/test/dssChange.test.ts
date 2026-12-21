import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { pool } from '../src/db.js'
import { isUnservedAlert, UNSERVED_RISE_ALERT, unservedRise } from '../src/dss.js'
import { signedSessionCookie } from './helpers.js'

// DSS function 5: the stored split (precompute/dss/access_change.py) and
// GET /api/dss/alerts, /api/dss/change. Read-only; no account is created.

const app = createApp()
let cookie = ''

beforeAll(async () => {
  cookie = await signedSessionCookie()
})

afterAll(async () => {
  await pool.end()
})

describe('alert rule', () => {
  it('compares whole people, rise >= 500', () => {
    expect(UNSERVED_RISE_ALERT).toBe(500)
    expect(unservedRise(84_029.3, 85_786.2)).toBe(1_757)
    expect(isUnservedAlert(1000, 1500)).toBe(true)
    expect(isUnservedAlert(1000, 1499.4)).toBe(false)
    expect(isUnservedAlert(1000.4, 1499.5)).toBe(true)
    expect(isUnservedAlert(1000.5, 1500.4)).toBe(false)
    expect(isUnservedAlert(2000, 1000)).toBe(false)
  })
})

describe('stored access change (spatial.dss_access_change)', () => {
  it('has 1,440 rows (2018-2025 x 180) that match assessment_results of both years', async () => {
    const { rows } = await pool.query<{ n: number; years: number[]; d_access_prev: number; d_access_now: number; d_without_prev: number; d_without_now: number }>(
      `select count(*)::int as n, array_agg(distinct an.analysis_year order by an.analysis_year) as years,
              max(abs(c.access_prev - p.access_pct::float8)) as d_access_prev,
              max(abs(c.access_now - r.access_pct::float8)) as d_access_now,
              max(abs(c.people_without_prev - (p.total_population - p.population_with_access)::float8)) as d_without_prev,
              max(abs(c.people_without_now - (r.total_population - r.population_with_access)::float8)) as d_without_now
         from spatial.dss_access_change c
         join spatial.analysis an on an.analysis_id = c.analysis_id
         join spatial.assessments a on a.analysis_id = c.analysis_id
         join spatial.assessment_results r on r.assessment_id = a.assessment_id and r.subdistrict_id = c.subdistrict_id
         join spatial.analysis pan on pan.analysis_year = an.analysis_year - 1
         join spatial.assessments pa on pa.analysis_id = pan.analysis_id
         join spatial.assessment_results p on p.assessment_id = pa.assessment_id and p.subdistrict_id = c.subdistrict_id`,
    )
    const r = rows[0]
    expect(r.n).toBe(1440)
    expect(r.years).toEqual([2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025])
    expect(r.d_access_prev).toBeLessThan(1e-9)
    expect(r.d_access_now).toBeLessThan(1e-9)
    expect(r.d_without_prev).toBeLessThan(1e-6)
    expect(r.d_without_now).toBeLessThan(1e-6)
  })

  it('splits every change into parts that add up (points and people)', async () => {
    const { rows } = await pool.query<{ pts: number; people: number; neg_ops: number }>(
      `select max(abs(effect_ops + effect_population - (access_now - access_prev))) as pts,
              max(abs(effect_ops_people + effect_population_people - (people_without_now - people_without_prev))) as people,
              min(effect_ops) as neg_ops
         from spatial.dss_access_change`,
    )
    expect(rows[0].pts).toBeLessThan(1e-9)
    expect(rows[0].people).toBeLessThan(1e-6)
    expect(rows[0].neg_ops).toBeGreaterThan(-1e-9) // no OPS closes in this data
  })
})

describe('GET /api/dss/alerts', () => {
  it('requires a signed-in session', async () => {
    expect((await request(app).get('/api/dss/alerts?year=2025')).status).toBe(401)
    expect((await request(app).get('/api/dss/change?year=2025&subdistrict=100508')).status).toBe(401)
  })

  it('rejects a bad year', async () => {
    const res = await request(app).get('/api/dss/alerts?year=2030').set('Cookie', cookie)
    expect(res.status).toBe(400)
  })

  it('gives the Phase A alert counts per year, largest rise first', async () => {
    const counts: number[] = []
    for (const year of [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]) {
      const res = await request(app).get(`/api/dss/alerts?year=${year}`).set('Cookie', cookie)
      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({ year, previous_year: year - 1, threshold_people: 500, unknown_opening_year_note: year === 2022 })
      const rises = res.body.alerts.map((a: { rise: number }) => a.rise)
      expect(rises).toEqual([...rises].sort((a, b) => b - a))
      for (const a of res.body.alerts) expect(a.rise).toBe(Math.round(a.people_without_now) - Math.round(a.people_without_prev))
      counts.push(res.body.alerts.length)
    }
    expect(counts).toEqual([9, 12, 2, 1, 2, 4, 5, 1])
  })

  it('Bang Chan 2018 is the largest rise: population grew, no new OPS reached it', async () => {
    const res = await request(app).get('/api/dss/alerts?year=2018').set('Cookie', cookie)
    const top = res.body.alerts[0]
    expect(top).toMatchObject({ subdistrict_name_en: 'Bang Chan', rise: 1757 })
    expect(Math.round(top.people_without_prev)).toBe(84_029)
    expect(Math.round(top.people_without_now)).toBe(85_786)
    expect(Math.round(top.effect_ops_people)).toBe(0)
  })

  it('has no previous year for 2017', async () => {
    const res = await request(app).get('/api/dss/alerts?year=2017').set('Cookie', cookie)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ year: 2017, previous_year: null, alerts: [] })
  })
})

describe('GET /api/dss/change', () => {
  it.each([
    ['year=2025', 'subdistrict is required'],
    ['year=2025&subdistrict=1005', 'subdistrict must be a 6-digit sub-district code'],
    ['year=2030&subdistrict=100508', 'year must be between'],
  ])('rejects %s with 400', async (qs, message) => {
    const res = await request(app).get(`/api/dss/change?${qs}`).set('Cookie', cookie)
    expect(res.status).toBe(400)
    expect(res.body.error).toContain(message)
  })

  it('returns 404 for an unknown sub-district', async () => {
    expect((await request(app).get('/api/dss/change?year=2025&subdistrict=109999').set('Cookie', cookie)).status).toBe(404)
  })

  it("returns one sub-district's split, and null for 2017", async () => {
    const res = await request(app).get('/api/dss/change?year=2019&subdistrict=101704').set('Cookie', cookie)
    expect(res.status).toBe(200)
    const c = res.body.change
    expect(c).toMatchObject({ subdistrict_name_en: 'Sam Sen Nok', rise: 966, alert: true })
    expect(c.effect_ops + c.effect_population).toBeCloseTo(c.access_now - c.access_prev, 9)
    const first = await request(app).get('/api/dss/change?year=2017&subdistrict=101704').set('Cookie', cookie)
    expect(first.body).toMatchObject({ previous_year: null, change: null })
  })
})
