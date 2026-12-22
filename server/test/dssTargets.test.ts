import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { pool } from '../src/db.js'
import { isValidTargetText, pathToTarget, targetMeasures } from '../src/dss.js'
import { signedSessionCookie } from './helpers.js'

// DSS function 4 (gap to targets): the rules, and GET /api/dss/targets
// against the real (read-only) data. No account is created.

const app = createApp()
let cookie = ''

beforeAll(async () => {
  cookie = await signedSessionCookie()
})

afterAll(async () => {
  await pool.end()
})

describe('pathToTarget (cumulative access after each recommended site)', () => {
  const sites = [
    { rank: 1, people_gained: 300, subdistrict_access_after: 15 },
    { rank: 2, people_gained: 200, subdistrict_access_after: 25 },
    { rank: 3, people_gained: 100, subdistrict_access_after: 30 },
  ]

  it('counts the sites until the cumulative access reaches the target', () => {
    expect(pathToTarget(10, sites, 20)).toEqual({ sites_needed: 2, reached: true, reached_access_pct: 25, sites_available: 3 })
    expect(pathToTarget(10, sites, 15)).toEqual({ sites_needed: 1, reached: true, reached_access_pct: 15, sites_available: 3 })
    expect(pathToTarget(10, sites, 30)).toMatchObject({ sites_needed: 3, reached: true })
  })

  it('needs no site when the target is already reached', () => {
    expect(pathToTarget(45, sites, 40)).toEqual({ sites_needed: 0, reached: true, reached_access_pct: 45, sites_available: 3 })
    expect(pathToTarget(40, [], 40)).toMatchObject({ sites_needed: 0, reached: true })
  })

  it('says how far the list gets when it is not enough', () => {
    expect(pathToTarget(10, sites, 100)).toEqual({ sites_needed: null, reached: false, reached_access_pct: 30, sites_available: 3 })
    expect(pathToTarget(10, [], 100)).toEqual({ sites_needed: null, reached: false, reached_access_pct: 10, sites_available: 0 })
  })
})

describe('targetMeasures', () => {
  const figures = { total_population: 1000, population_with_access: 300, ops_area_sqm: 2500, people_within_800m_outside: 150 }

  it('gives the gap in points and people, 800 m access and m2 per person', () => {
    const m = targetMeasures(figures, 100)
    expect(m.access_pct).toBeCloseTo(30)
    expect(m.gap_pct_points).toBeCloseTo(70)
    expect(m.people_needed).toBeCloseTo(700)
    expect(m.access_800m_people).toBe(450)
    expect(m.access_800m_pct).toBeCloseTo(45)
    expect(m.ops_sqm_per_person).toBeCloseTo(2.5)
  })

  it('never shows a negative gap once the target is met', () => {
    const m = targetMeasures(figures, 20)
    expect(m.gap_pct_points).toBe(0)
    expect(m.people_needed).toBe(0)
  })

  it('accepts targets 0-100 with at most one decimal', () => {
    for (const ok of ['0', '40', '100', '62.5']) expect(isValidTargetText(ok)).toBe(true)
    for (const bad of ['-1', '101', '100.1', '40.25', 'abc', '', '1e2', ' 40']) expect(isValidTargetText(bad)).toBe(false)
  })
})

describe('GET /api/dss/targets', () => {
  it('requires a signed-in session', async () => {
    const res = await request(app).get('/api/dss/targets?year=2025&area=bangkok')
    expect(res.status).toBe(401)
  })

  it.each([
    ['target=101', 'target must be a number from 0 to 100'],
    ['target=-5', 'target must be a number from 0 to 100'],
    ['target=abc', 'target must be a number from 0 to 100'],
    ['target=40&target=50', 'target must be given once'],
    ['area=12', 'area must be'],
    ['year=2030', 'year must be between'],
  ])('rejects %s with 400', async (qs, message) => {
    const res = await request(app).get(`/api/dss/targets?${qs}`).set('Cookie', cookie)
    expect(res.status).toBe(400)
    expect(res.body.error).toContain(message)
  })

  it('returns 404 for an unknown area', async () => {
    const res = await request(app).get('/api/dss/targets?area=109999').set('Cookie', cookie)
    expect(res.status).toBe(404)
  })

  it('Bangkok 2025 at 100%: people still needed = everyone without access; 800 m access from the Gap Grid', async () => {
    const res = await request(app).get('/api/dss/targets?year=2025&area=bangkok&target=100').set('Cookie', cookie)
    expect(res.status).toBe(200)
    const { totals, subdistricts, path } = res.body
    expect(Math.round(totals.people_needed)).toBe(3_651_347)
    expect(subdistricts).toHaveLength(180)
    expect(path).toEqual({ available: false, reason: 'level' })

    // 800 m access = (with access + gap-grid people within 800 m) / total, summed first
    const { rows } = await pool.query<{ pct: number }>(
      `select (sum(ar.population_with_access) + (select sum(g.population) from spatial.dss_gap_grid g join spatial.analysis an using (analysis_id)
                                                  where an.analysis_year = 2025 and g.distance_m <= 800))::float8
              / sum(ar.total_population)::float8 * 100 as pct
         from spatial.assessment_results ar join spatial.assessments a using (assessment_id) join spatial.analysis an using (analysis_id)
        where an.analysis_year = 2025`,
    )
    expect(totals.access_800m_pct).toBeCloseTo(rows[0].pct, 9)
    expect(totals.access_800m_pct).toBeGreaterThan(totals.access_pct)
    const sumNeeded = subdistricts.reduce((n: number, s: { people_needed: number }) => n + s.people_needed, 0)
    expect(sumNeeded).toBeCloseTo(totals.people_needed, 3) // at 100% nobody is over the target
  })

  it('defaults to 50% (adapted from Green Bangkok 2030)', async () => {
    const res = await request(app).get('/api/dss/targets?year=2025&area=bangkok').set('Cookie', cookie)
    expect(res.status).toBe(200)
    expect(res.body.target_pct).toBe(50)
    const { total_population, population_with_access } = res.body.totals
    expect(res.body.totals.people_needed).toBeCloseTo(0.5 * total_population - population_with_access, 6)
  })

  it('sums a district before dividing', async () => {
    const res = await request(app).get('/api/dss/targets?year=2025&area=1026&target=100').set('Cookie', cookie)
    expect(res.status).toBe(200)
    const { totals, subdistricts } = res.body
    const total = subdistricts.reduce((n: number, s: { total_population: number }) => n + s.total_population, 0)
    const withAccess = subdistricts.reduce((n: number, s: { population_with_access: number }) => n + s.population_with_access, 0)
    expect(totals.access_pct).toBeCloseTo((withAccess / total) * 100, 9)
    expect(res.body.area.level).toBe('district')
  })

  it('gives the path for a sub-district in 2025 from its recommended sites, and hides it for other years', async () => {
    const { rows } = await pool.query<{ code: string }>(
      `select s.subdistrict_code as code from spatial.dss_recommendations r join spatial.subdistricts s on s.subdistrict_id = r.scope_subdistrict_id
        where r.scope = 'subdistrict' and r.rank = 5 order by r.subdistrict_access_after limit 1`,
    )
    const code = rows[0].code
    const full = await request(app).get(`/api/dss/targets?year=2025&area=${code}&target=100`).set('Cookie', cookie)
    expect(full.status).toBe(200)
    expect(full.body.path).toMatchObject({ available: true, reached: false, sites_needed: null, sites_available: 5 })
    expect(full.body.path.reached_access_pct).toBeCloseTo(full.body.path.sites[4].subdistrict_access_after, 9)

    const first = full.body.path.sites[0].subdistrict_access_after
    const low = await request(app).get(`/api/dss/targets?year=2025&area=${code}&target=${Math.floor(first * 10) / 10}`).set('Cookie', cookie)
    expect(low.body.path).toMatchObject({ reached: true, sites_needed: 1 })

    const other = await request(app).get(`/api/dss/targets?year=2024&area=${code}`).set('Cookie', cookie)
    expect(other.body.path).toEqual({ available: false, reason: 'year' })
  })
})
