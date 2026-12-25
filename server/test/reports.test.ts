import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { appPool, pool } from '../src/db.js'
import { countPdfPages, type RenderInput, type ReportRenderer } from '../src/report/renderer.js'
import { decideRequest, printPath, REPORT_ORIGIN, reportFileName } from '../src/report/requestPolicy.js'
import { parseReportRequest, reportAggregates } from '../src/routes/reports.js'
import { cleanupTestUsers, login, registerUser, signedSessionCookie, STRONG_PASSWORD, testEmail } from './helpers.js'

// Report generation: what the headless page may load, the PDF request, the
// report's area figures (GET /api/reports/aggregates, read-only) and
// POST /api/reports/pdf with a stub renderer (no browser). The PDF itself is
// checked in reportPdf.test.ts.

/** A renderer that records its calls and returns a tiny fake PDF. */
class StubRenderer implements ReportRenderer {
  calls: RenderInput[] = []
  active = 0
  max = 2
  tryAcquire() {
    if (this.active >= this.max) return false
    this.active += 1
    return true
  }
  release() {
    this.active -= 1
  }
  async render(input: RenderInput) {
    this.calls.push(input)
    return { pdf: Buffer.from('%PDF-1.4 stub'), pages: 1 }
  }
  async close() {}
}

let cookie = ''

beforeAll(async () => {
  cookie = await signedSessionCookie()
})

afterAll(async () => {
  await cleanupTestUsers()
  await pool.end()
  await appPool.end()
})

describe('what the headless report page may load', () => {
  const at = (path: string) => `${REPORT_ORIGIN}${path}`

  it('forwards GET /api/* except the account routes', () => {
    expect(decideRequest('GET', at('/api/results?year=2025&level=bangkok'))).toBe('api')
    expect(decideRequest('GET', at('/api/dss/priority?year=2025'))).toBe('api')
    expect(decideRequest('GET', at('/api/auth/me'))).toBe('api')
    expect(decideRequest('GET', at('/api/auth/profile'))).toBe('abort')
    expect(decideRequest('POST', at('/api/auth/logout'))).toBe('abort')
    expect(decideRequest('POST', at('/api/reports/pdf'))).toBe('abort')
    expect(decideRequest('GET', at('/api/reports/pdf'))).toBe('abort')
  })

  it("serves the app's own files and blocks every other host", () => {
    expect(decideRequest('GET', at('/reports/print?scope=bangkok&code=bangkok&year=2025&lang=th'))).toBe('static')
    expect(decideRequest('GET', at('/assets/index-abc.js'))).toBe('static')
    expect(decideRequest('GET', 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai')).toBe('abort')
    expect(decideRequest('GET', 'https://a.tile.openstreetmap.org/1/1/1.png')).toBe('abort')
    expect(decideRequest('GET', 'http://localhost:3001/api/results')).toBe('abort')
    expect(decideRequest('GET', 'not a url')).toBe('abort')
  })

  it('names the file without user data', () => {
    const r = { scope: 'subdistrict', code: '101704', year: 2019, lang: 'th' } as const
    expect(reportFileName(r)).toBe('GO-SPAce_subdistrict_101704_2019_th.pdf')
    expect(printPath(r)).toBe('/reports/print?scope=subdistrict&code=101704&year=2019&lang=th')
  })

  it('counts PDF pages', () => {
    expect(countPdfPages(Buffer.from('<< /Type /Pages /Count 2 >> << /Type /Page >> << /Type/Page /Parent 1 0 R >>'))).toBe(2)
  })
})

describe('PDF request body', () => {
  it('accepts the three scopes', () => {
    expect(parseReportRequest({ scope: 'subdistrict', code: '101704', year: 2019, lang: 'th' })).toEqual({ scope: 'subdistrict', code: '101704', year: 2019, lang: 'th' })
    expect(parseReportRequest({ scope: 'district', code: '1026', year: '2025', lang: 'en' })).toMatchObject({ code: '1026', year: 2025 })
    expect(parseReportRequest({ scope: 'bangkok', year: 2025, lang: 'en' })).toMatchObject({ code: 'bangkok' })
  })

  it.each([
    [{ scope: 'city', code: 'bangkok', year: 2025, lang: 'en' }, 'scope must be one of'],
    [{ scope: 'district', code: '101704', year: 2025, lang: 'en' }, 'code must be a 4-digit district code'],
    [{ scope: 'subdistrict', code: '1017', year: 2025, lang: 'en' }, 'code must be a 6-digit sub-district code'],
    [{ scope: 'bangkok', code: '1000', year: 2025, lang: 'en' }, 'code must be "bangkok"'],
    [{ scope: 'bangkok', year: 2016, lang: 'en' }, 'year must be between 2017 and 2025'],
    [{ scope: 'bangkok', year: 2025, lang: 'fr' }, 'lang must be one of'],
    [null, 'scope must be one of'],
  ])('rejects %j', (body, message) => {
    expect(() => parseReportRequest(body)).toThrow(message)
  })
})

describe('GET /api/reports/aggregates', () => {
  const app = createApp({ reportRenderer: new StubRenderer() })

  it('requires a signed-in session and a valid area and year', async () => {
    expect((await request(app).get('/api/reports/aggregates?area=bangkok&year=2025')).status).toBe(401)
    expect((await request(app).get('/api/reports/aggregates?area=12&year=2025').set('Cookie', cookie)).status).toBe(400)
    expect((await request(app).get('/api/reports/aggregates?area=bangkok&year=2030').set('Cookie', cookie)).status).toBe(400)
    expect((await request(app).get('/api/reports/aggregates?area=109999&year=2025').set('Cookie', cookie)).status).toBe(404)
  })

  it('gives a sub-district the same split as /api/dss/change (Sam Sen Nok 2022)', async () => {
    const [agg, change] = await Promise.all([
      request(app).get('/api/reports/aggregates?area=101704&year=2022').set('Cookie', cookie),
      request(app).get('/api/dss/change?year=2022&subdistrict=101704').set('Cookie', cookie),
    ])
    expect(agg.status).toBe(200)
    for (const key of ['access_prev', 'access_now', 'effect_ops', 'people_without_now', 'effect_ops_people'] as const)
      expect(agg.body.change[key]).toBeCloseTo(change.body.change[key], 9)
    expect(agg.body.change.rise).toBe(change.body.change.rise)
    expect(agg.body.unknown_opening_year_note).toBe(true)
  })

  it('has no change for 2017; a district alerts at 1,000 people, a sub-district at 500, Bangkok never', async () => {
    const first = await reportAggregates('bangkok', 2017)
    expect(first.change).toBeNull()
    expect(first.previous_year).toBeNull()
    const nongChok = await reportAggregates('1003', 2025) // +2,441 in 2025
    expect(nongChok).toMatchObject({ threshold_people: 1000, change: { rise: 2441, alert: true } })
    const dinDaeng = await reportAggregates('1026', 2025)
    expect(dinDaeng.change!.rise).toBeLessThan(1000)
    expect(dinDaeng.change!.alert).toBe(false)
    expect(await reportAggregates('101704', 2019)).toMatchObject({ threshold_people: 500, change: { rise: 966, alert: true } })
    expect((await reportAggregates('bangkok', 2025)).change!.alert).toBe(false)
  })

  it('every year, every district and Bangkok: access from the sums = assessment_results; Gap Grid people = people without access', async () => {
    const { rows: areas } = await pool.query<{ code: string }>(`select 'bangkok' as code union all (select district_code from spatial.districts order by 1)`)
    const { rows: truth } = await pool.query<{ year: number; code: string; access: number; without: number }>(
      `select an.analysis_year as year, x.code,
              sum(ar.population_with_access)::float8 / sum(ar.total_population)::float8 * 100 as access,
              sum(ar.total_population - ar.population_with_access)::float8 as without
         from spatial.assessment_results ar
         join spatial.assessments a using (assessment_id) join spatial.analysis an using (analysis_id)
         join spatial.subdistricts s using (subdistrict_id) join spatial.districts d using (district_id)
         cross join lateral (values ('bangkok'), (d.district_code)) as x(code)
        where an.analysis_year between 2017 and 2025
        group by 1, 2`,
    )
    const expected = new Map(truth.map((t) => [`${t.year}:${t.code}`, t]))
    let accessNow = 0
    let accessPrev = 0
    let gapPeople = 0
    let splitPoints = 0
    let splitPeople = 0
    let checked = 0
    for (let year = 2017; year <= 2025; year++) {
      const results = await Promise.all(areas.map((a) => reportAggregates(a.code, year)))
      for (const r of results) {
        const now = expected.get(`${year}:${r.area.code}`)!
        gapPeople = Math.max(gapPeople, Math.abs(r.gap.people_outside - now.without), Math.abs(r.people_without_access - now.without))
        if (r.change) {
          const prev = expected.get(`${year - 1}:${r.area.code}`)!
          accessNow = Math.max(accessNow, Math.abs(r.change.access_now - now.access))
          accessPrev = Math.max(accessPrev, Math.abs(r.change.access_prev - prev.access))
          splitPoints = Math.max(splitPoints, Math.abs(r.change.effect_ops + r.change.effect_population - (r.change.access_now - r.change.access_prev)))
          splitPeople = Math.max(splitPeople, Math.abs(r.change.effect_ops_people + r.change.effect_population_people - (r.change.people_without_now - r.change.people_without_prev)))
        }
        checked += 1
      }
    }
    console.info(`[aggregates] ${checked} area-years; max diff access_now ${accessNow.toExponential(1)}, access_prev ${accessPrev.toExponential(1)} points; ` +
      `Gap Grid people vs without access ${gapPeople.toExponential(1)}; split ${splitPoints.toExponential(1)} points, ${splitPeople.toExponential(1)} people`)
    expect(checked).toBe(9 * 51)
    expect(accessNow).toBeLessThan(1e-9)
    expect(accessPrev).toBeLessThan(1e-9)
    expect(gapPeople).toBeLessThan(1e-4)
    expect(splitPoints).toBeLessThan(1e-9)
    expect(splitPeople).toBeLessThan(1e-6)
  }, 120_000)
})

describe('POST /api/reports/pdf', () => {
  const body = { scope: 'subdistrict', code: '101704', year: 2019, lang: 'th' }

  it('requires a signed-in session', async () => {
    const app = createApp({ reportRenderer: new StubRenderer() })
    expect((await request(app).post('/api/reports/pdf').send(body)).status).toBe(401)
  })

  it('rejects a bad request (400) and an unknown area (404)', async () => {
    const app = createApp({ reportRenderer: new StubRenderer() })
    expect((await request(app).post('/api/reports/pdf').set('Cookie', cookie).send({ ...body, lang: 'fr' })).status).toBe(400)
    expect((await request(app).post('/api/reports/pdf').set('Cookie', cookie).send({ ...body, code: '109999' })).status).toBe(404)
  })

  it('answers 503 when the renders are busy', async () => {
    const renderer = new StubRenderer()
    renderer.max = 0
    const res = await request(createApp({ reportRenderer: renderer })).post('/api/reports/pdf').set('Cookie', cookie).send(body)
    expect(res.status).toBe(503)
    expect(res.headers['retry-after']).toBe('15')
    expect(renderer.calls).toHaveLength(0)
  })

  it('returns the PDF, passes the session only to the renderer, logs report_pdf, and rate-limits per user', async () => {
    const renderer = new StubRenderer()
    const app = createApp({ reportRenderer: renderer, reportLimits: { perMinute: 2, perHour: 30 } })
    const email = testEmail('report')
    const userId = await registerUser(app, email)
    const session = await login(app, email, STRONG_PASSWORD)

    const res = await request(app).post('/api/reports/pdf').set('Cookie', session.cookie!).send(body)
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.headers['content-disposition']).toBe('attachment; filename="GO-SPAce_subdistrict_101704_2019_th.pdf"')
    expect(renderer.calls[0]).toMatchObject({ ...body, sessionCookie: session.cookie })
    expect(renderer.calls[0].apiBase).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(renderer.active).toBe(0)

    const { rows } = await appPool.query<{ action: string; attempted_email: string | null }>(
      `select action, attempted_email from app.user_activity_logs where user_id = $1 and action = 'report_pdf'`,
      [userId],
    )
    expect(rows).toEqual([{ action: 'report_pdf', attempted_email: null }])

    expect((await request(app).post('/api/reports/pdf').set('Cookie', session.cookie!).send(body)).status).toBe(200)
    const limited = await request(app).post('/api/reports/pdf').set('Cookie', session.cookie!).send(body)
    expect(limited.status).toBe(429)
    expect(limited.body.code).toBe('RATE_LIMITED')
    expect(renderer.calls).toHaveLength(2)
  })
})
