// What the headless report page may load. It runs at an origin that can
// never resolve (REPORT_ORIGIN); every request it makes is answered by the
// renderer itself (report/renderer.ts), according to this policy:
//   'api'    — forwarded to this API with the requesting user's session
//              cookie, added on the server (the page never holds it);
//   'static' — the web app's files (built dist/, or the Vite dev server);
//   'abort'  — everything else: other hosts (fonts CDN, tile servers, any
//              third party), non-GET requests, and the account routes.

export const REPORT_ORIGIN = 'http://report.gospace.invalid'

export type RequestDecision = 'api' | 'static' | 'abort'

/** The only account route the page needs: RequireAuth's session check. */
const ALLOWED_AUTH_PATHS = new Set(['/api/auth/me'])

export function decideRequest(method: string, rawUrl: string): RequestDecision {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return 'abort'
  }
  if (url.origin !== REPORT_ORIGIN) return 'abort'
  if (method.toUpperCase() !== 'GET') return 'abort'
  const path = url.pathname
  if (path === '/api' || path.startsWith('/api/')) {
    if (path.startsWith('/api/auth/') && !ALLOWED_AUTH_PATHS.has(path)) return 'abort'
    if (path.startsWith('/api/reports/pdf')) return 'abort'
    return 'api'
  }
  return 'static'
}

export const REPORT_SCOPES = ['subdistrict', 'district', 'bangkok'] as const
export type ReportScope = (typeof REPORT_SCOPES)[number]
export const REPORT_LANGUAGES = ['en', 'th'] as const
export type ReportLanguage = (typeof REPORT_LANGUAGES)[number]

export type ReportRequest = { scope: ReportScope; code: string; year: number; lang: ReportLanguage }

/** The print route the renderer opens (also the /reports preview). */
export function printPath(r: ReportRequest): string {
  const params = new URLSearchParams({ scope: r.scope, code: r.code, year: String(r.year), lang: r.lang })
  return `/reports/print?${params.toString()}`
}

/** GO-SPAce_<scope>_<code>_<year>_<lang>.pdf — no user data. */
export function reportFileName(r: ReportRequest): string {
  return `GO-SPAce_${r.scope}_${r.code}_${r.year}_${r.lang}.pdf`
}
