import { Router, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { logActivity, requireAuth, SESSION_COOKIE, type AuthedRequest } from '../auth.js'
import { appPool, query } from '../db.js'
import { isUnservedAlert, UNKNOWN_OPENING_YEAR, UNSERVED_RISE_ALERT, unservedRise } from '../dss.js'
import { RenderTimeoutError, ReportPageError, type ReportRenderer } from '../report/renderer.js'
import { REPORT_LANGUAGES, REPORT_SCOPES, reportFileName, type ReportRequest } from '../report/requestPolicy.js'
import { badRequest, HttpError, parseAreaCode, parseInteger } from '../validate.js'
import { isYearInRange, MAX_YEAR, MIN_YEAR } from '../yearRange.js'
import { resolveYear } from '../years.js'
import { GAP_CLASSES, RECOMMEND_YEAR } from './dss.js'

// Report generation (/reports): the PDF endpoint and the figures the report
// needs that no other endpoint gives for a district or Bangkok. Read-only on
// schema spatial; the PDF endpoint writes one app.user_activity_logs row
// (action 'report_pdf') per report, like the other logged actions.

type AreaLevel = 'subdistrict' | 'district' | 'bangkok'
type Area = { level: AreaLevel; code: string; name_en: string; name_th: string; district_code: string | null; district_name_en: string | null; district_name_th: string | null }

function levelOf(code: string): AreaLevel {
  return code === 'bangkok' ? 'bangkok' : code.length === 4 ? 'district' : 'subdistrict'
}

async function findArea(code: string): Promise<Area | null> {
  const level = levelOf(code)
  if (level === 'bangkok') return { level, code, name_en: 'Bangkok', name_th: 'กรุงเทพมหานคร', district_code: null, district_name_en: null, district_name_th: null }
  if (level === 'district') {
    const [d] = await query<{ name_en: string; name_th: string }>(
      'report district',
      'select district_name_en as name_en, district_name_th as name_th from spatial.districts where district_code = $1',
      [code],
    )
    return d ? { level, code, ...d, district_code: null, district_name_en: null, district_name_th: null } : null
  }
  const [s] = await query<{ name_en: string; name_th: string; district_code: string; district_name_en: string; district_name_th: string }>(
    'report subdistrict',
    `select s.subdistrict_name_en as name_en, s.subdistrict_name_th as name_th, d.district_code, d.district_name_en, d.district_name_th
       from spatial.subdistricts s join spatial.districts d on d.district_id = s.district_id where s.subdistrict_code = $1`,
    [code],
  )
  return s ? { level, code, ...s } : null
}

/** SQL filter on s (subdistricts) / d (districts) for the area, with its parameter. */
function areaFilter(area: Area, param: number): { sql: string; params: unknown[] } {
  if (area.level === 'bangkok') return { sql: 'true', params: [] }
  if (area.level === 'district') return { sql: `d.district_code = $${param}`, params: [area.code] }
  return { sql: `s.subdistrict_code = $${param}`, params: [area.code] }
}

const AREA_JOIN = 'join spatial.subdistricts s on s.subdistrict_id = x.subdistrict_id join spatial.districts d on d.district_id = s.district_id'

/**
 * The report's area figures for a year: the Gap Grid classes summed over the
 * area, people without access (assessment_results), and the change from the
 * previous year with its split, from the summed people of
 * spatial.dss_access_change (access recomputed from the sums, never an
 * average of percentages). A sub-district gives the same split as
 * /api/dss/change.
 */
export async function reportAggregates(code: string, year: number) {
  const area = await findArea(code)
  if (!area) throw new HttpError(404, `Unknown area ${code}`)
  const info = await resolveYear(year)
  const filter = areaFilter(area, 2)

  const [gapRows, [without], [threshold]] = await Promise.all([
    query<{ class: number; cells: number; population: number; critical_cells: number; critical_population: number }>(
      'report gap',
      `select x.distance_class::int as class, count(*)::int as cells, sum(x.population)::float8 as population,
              (count(*) filter (where x.is_critical))::int as critical_cells,
              coalesce(sum(x.population) filter (where x.is_critical), 0)::float8 as critical_population
         from spatial.dss_gap_grid x ${AREA_JOIN}
        where x.analysis_id = $1 and ${filter.sql}
        group by 1 order by 1`,
      [info.analysis_id, ...filter.params],
    ),
    query<{ total_population: number; population_with_access: number }>(
      'report without',
      `select sum(x.total_population)::float8 as total_population, sum(x.population_with_access)::float8 as population_with_access
         from spatial.assessment_results x ${AREA_JOIN}
        where x.assessment_id = $1 and ${filter.sql}`,
      [info.assessment_id, ...filter.params],
    ),
    query<{ n: number }>('report gap check', 'select count(*)::int as n from spatial.dss_gap_thresholds where analysis_id = $1', [info.analysis_id]),
  ])
  if (!threshold || threshold.n === 0) throw new HttpError(500, `Gap grid not computed for ${year} (run precompute/dss/gap_grid.py)`)

  const classes = GAP_CLASSES.map((c) => {
    const row = gapRows.find((r) => r.class === c.class)
    return { ...c, cells: row?.cells ?? 0, population: row?.population ?? 0, critical_cells: row?.critical_cells ?? 0, critical_population: row?.critical_population ?? 0 }
  })

  let change = null
  if (year > MIN_YEAR) {
    const [sums] = await query<{ n: number; tp: number; tn: number; wp: number; wc: number; wn: number }>(
      'report change',
      `select count(*)::int as n, sum(x.total_population_prev) as tp, sum(x.total_population_now) as tn,
              sum(x.people_without_prev) as wp, sum(x.people_without_counterfactual) as wc, sum(x.people_without_now) as wn
         from spatial.dss_access_change x ${AREA_JOIN}
        where x.analysis_id = $1 and ${filter.sql}`,
      [info.analysis_id, ...filter.params],
    )
    if (!sums || sums.n === 0) throw new HttpError(500, `Access change not computed for ${year} (run precompute/dss/access_change.py)`)
    const accessPrev = ((sums.tp - sums.wp) / sums.tp) * 100
    const accessCf = ((sums.tp - sums.wc) / sums.tp) * 100
    const accessNow = ((sums.tn - sums.wn) / sums.tn) * 100
    change = {
      // Same shape as /api/dss/change, so the web reuses its split and cause sentence.
      subdistrict_code: area.code,
      subdistrict_name_en: area.name_en,
      subdistrict_name_th: area.name_th,
      district_code: area.district_code ?? area.code,
      district_name_en: area.district_name_en ?? area.name_en,
      district_name_th: area.district_name_th ?? area.name_th,
      total_population_prev: sums.tp,
      total_population_now: sums.tn,
      people_without_prev: sums.wp,
      people_without_counterfactual: sums.wc,
      people_without_now: sums.wn,
      access_prev: accessPrev,
      access_counterfactual: accessCf,
      access_now: accessNow,
      effect_ops: accessCf - accessPrev,
      effect_population: accessNow - accessCf,
      effect_ops_people: sums.wc - sums.wp,
      effect_population_people: sums.wn - sums.wc,
      rise: unservedRise(sums.wp, sums.wn),
      // The alert rule is defined per sub-district; districts and Bangkok list their sub-districts' alerts instead.
      alert: area.level === 'subdistrict' && isUnservedAlert(sums.wp, sums.wn),
    }
  }

  // For a district in 2025: each of its sub-districts' first recommended site.
  let subdistrict_first_sites: unknown[] = []
  if (area.level === 'district' && year === RECOMMEND_YEAR) {
    subdistrict_first_sites = await query(
      'report first sites',
      `select s.subdistrict_code, s.subdistrict_name_en, s.subdistrict_name_th, x.people_gained, x.subdistrict_access_before, x.subdistrict_access_after
         from spatial.dss_recommendations x
         join spatial.analysis an on an.analysis_id = x.analysis_id and an.analysis_year = $1
         join spatial.subdistricts s on s.subdistrict_id = x.scope_subdistrict_id
         join spatial.districts d on d.district_id = s.district_id
        where x.scope = 'subdistrict' and x.rank = 1 and d.district_code = $2
        order by x.people_gained desc, s.subdistrict_code`,
      [RECOMMEND_YEAR, area.code],
    )
  }

  return {
    year,
    previous_year: year > MIN_YEAR ? year - 1 : null,
    threshold_people: UNSERVED_RISE_ALERT,
    unknown_opening_year_note: year === UNKNOWN_OPENING_YEAR,
    area: { level: area.level, code: area.code, name_en: area.name_en, name_th: area.name_th },
    total_population: without.total_population,
    population_with_access: without.population_with_access,
    people_without_access: without.total_population - without.population_with_access,
    gap: {
      classes,
      people_outside: classes.reduce((n, c) => n + c.population, 0),
      critical_population: classes.reduce((n, c) => n + c.critical_population, 0),
    },
    change,
    subdistrict_first_sites,
  }
}

/** The PDF request body: { scope, code, year, lang }; Bangkok's code is "bangkok". */
export function parseReportRequest(body: unknown): ReportRequest {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const scope = b.scope
  if (typeof scope !== 'string' || !(REPORT_SCOPES as readonly string[]).includes(scope)) throw badRequest(`scope must be one of: ${REPORT_SCOPES.join(', ')}`)
  const code = scope === 'bangkok' && (b.code === undefined || b.code === '') ? 'bangkok' : b.code
  if (typeof code !== 'string') throw badRequest('code is required')
  const pattern = scope === 'subdistrict' ? /^\d{6}$/ : scope === 'district' ? /^\d{4}$/ : /^bangkok$/
  if (!pattern.test(code)) throw badRequest(scope === 'bangkok' ? 'code must be "bangkok"' : `code must be a ${scope === 'subdistrict' ? 6 : 4}-digit ${scope === 'subdistrict' ? 'sub-district' : 'district'} code`)
  const year = typeof b.year === 'number' ? b.year : typeof b.year === 'string' && /^\d{4}$/.test(b.year) ? Number(b.year) : NaN
  if (!isYearInRange(year)) throw badRequest(`year must be between ${MIN_YEAR} and ${MAX_YEAR}`)
  const lang = b.lang
  if (typeof lang !== 'string' || !(REPORT_LANGUAGES as readonly string[]).includes(lang)) throw badRequest('lang must be one of: en, th')
  return { scope: scope as ReportRequest['scope'], code, year, lang: lang as ReportRequest['lang'] }
}

export type ReportLimits = { perMinute: number; perHour: number }
const DEFAULT_LIMITS: ReportLimits = { perMinute: 5, perHour: 30 }

function userLimiter(windowMs: number, limit: number) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // After requireAuth: one budget per user, wherever they connect from.
    keyGenerator: (req) => `user:${(req as AuthedRequest).userId}`,
    handler: (_req, res) => {
      res.status(429).json({ error: 'Too many reports. Try again later.', code: 'RATE_LIMITED' })
    },
  })
}

/** GET /api/reports/aggregates and POST /api/reports/pdf. A factory, so each app (each test) gets its own renderer and counters. */
export function createReportsRouter(renderer: ReportRenderer, limits: ReportLimits = DEFAULT_LIMITS): Router {
  const router = Router()

  /** GET /api/reports/aggregates?area=<bangkok|district|sub-district code>&year= — signed in only. */
  router.get('/reports/aggregates', requireAuth, async (req, res) => {
    const code = parseAreaCode(req.query.area)
    const year = parseInteger(req.query.year, 'year')
    if (!isYearInRange(year)) throw badRequest(`year must be between ${MIN_YEAR} and ${MAX_YEAR}`)
    res.json(await reportAggregates(code, year))
  })

  /** POST /api/reports/pdf { scope, code, year, lang } — signed in only; returns application/pdf. */
  router.post('/reports/pdf', requireAuth, userLimiter(60_000, limits.perMinute), userLimiter(60 * 60_000, limits.perHour), async (req: Request, res: Response) => {
    const report = parseReportRequest(req.body)
    if (!(await findArea(report.code))) throw new HttpError(404, `Unknown area ${report.code}`)
    if (!renderer.tryAcquire()) {
      res.set('Retry-After', '15').status(503).json({ error: 'Reports are busy. Try again in a moment.', code: 'BUSY' })
      return
    }
    const started = performance.now()
    try {
      const { pdf, pages } = await renderer.render({
        ...report,
        sessionCookie: `${SESSION_COOKIE}=${req.cookies[SESSION_COOKIE]}`,
        apiBase: `http://127.0.0.1:${req.socket.localPort}`,
      })
      await logActivity(appPool, { userId: (req as AuthedRequest).userId, action: 'report_pdf' })
      const ms = performance.now() - started
      console.info(`[report] ${report.scope} ${report.code} ${report.year} ${report.lang}: ${pages} pages, ${Math.round(pdf.length / 1024)} kB, ${ms.toFixed(0)} ms`)
      res
        .status(200)
        .set('Content-Type', 'application/pdf')
        .set('Content-Disposition', `attachment; filename="${reportFileName(report)}"`)
        .set('Cache-Control', 'no-store')
        .send(pdf)
    } catch (error) {
      console.error(`[report] ${report.scope} ${report.code} ${report.year} ${report.lang} failed:`, error instanceof Error ? error.message : error)
      if (error instanceof RenderTimeoutError) throw new HttpError(504, 'The report took too long. Try again.', 'TIMEOUT')
      if (error instanceof ReportPageError) throw new HttpError(502, 'The report page could not load its data.', 'REPORT_PAGE')
      throw new HttpError(500, 'The report could not be generated.', 'RENDER_FAILED')
    } finally {
      renderer.release()
    }
  })

  return router
}
