import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, BrowserContext, Route } from 'playwright-core'
import { decideRequest, printPath, REPORT_ORIGIN, type ReportRequest } from './requestPolicy.js'

// Renders /reports/print to an A4 PDF with headless Chromium (playwright-core,
// browser installed by `npm --prefix server run browsers:install` into
// server/.playwright). See requestPolicy.ts for what the page may load.

const SERVER_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const DIST_DIR = path.resolve(SERVER_ROOT, '../dist')

export const MAX_CONCURRENT_RENDERS = 2
const PAGE_LOAD_TIMEOUT_MS = 15_000
const READY_TIMEOUT_MS = 20_000
const PDF_TIMEOUT_MS = 15_000
export const RENDER_TIMEOUT_MS = 45_000
const BROWSER_IDLE_MS = 5 * 60_000

export type RenderInput = ReportRequest & {
  /** The requesting user's "gospace_session=…" cookie, added to forwarded API requests only. */
  sessionCookie: string
  /** Where this API listens, e.g. http://127.0.0.1:3001. */
  apiBase: string
}

export type RenderResult = { pdf: Buffer; pages: number }

export interface ReportRenderer {
  /** False when MAX_CONCURRENT_RENDERS are already running (the caller answers 503). */
  tryAcquire(): boolean
  release(): void
  render(input: RenderInput): Promise<RenderResult>
  close(): Promise<void>
}

export class RenderTimeoutError extends Error {}
export class ReportPageError extends Error {}

/** Where the web app's files come from: REPORT_WEB_ORIGIN (dev: the Vite server), else the built dist/. */
export function webSource(): { origin: string } | { dir: string } {
  const configured = process.env.REPORT_WEB_ORIGIN?.trim()
  const origin = configured || (process.env.NODE_ENV === 'development' ? 'http://localhost:5173' : '')
  return origin ? { origin: origin.replace(/\/$/, '') } : { dir: DIST_DIR }
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.geojson': 'application/geo+json',
}

async function serveFromDir(route: Route, dir: string, pathname: string): Promise<void> {
  const decoded = decodeURIComponent(pathname)
  const file = path.resolve(dir, `.${decoded}`)
  if (file !== dir && !file.startsWith(dir + path.sep)) return route.abort()
  const isFile = await stat(file).then((s) => s.isFile(), () => false)
  // SPA fallback: routes without a file extension get index.html.
  const target = isFile ? file : path.extname(decoded) ? null : path.join(dir, 'index.html')
  if (!target) return route.fulfill({ status: 404, body: 'Not found' })
  const body = await readFile(target)
  return route.fulfill({ status: 200, body, contentType: CONTENT_TYPES[path.extname(target)] ?? 'application/octet-stream' })
}

async function forward(route: Route, target: string, headers: Record<string, string>): Promise<void> {
  const res = await fetch(target, { headers, redirect: 'manual' })
  const body = Buffer.from(await res.arrayBuffer())
  return route.fulfill({ status: res.status, body, contentType: res.headers.get('content-type') ?? 'application/octet-stream' })
}

/** Pages in a PDF (counts the page objects; used only for the log line). */
export function countPdfPages(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length
}

async function withTimeout<T>(work: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout()
      reject(new RenderTimeoutError(`Report took longer than ${ms / 1000} s`))
    }, ms)
  })
  try {
    return await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
  }
}

export class PlaywrightReportRenderer implements ReportRenderer {
  private browser: Promise<Browser> | null = null
  private active = 0
  private idleTimer: NodeJS.Timeout | null = null

  tryAcquire(): boolean {
    if (this.active >= MAX_CONCURRENT_RENDERS) return false
    this.active += 1
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = null
    return true
  }

  release(): void {
    this.active = Math.max(0, this.active - 1)
    if (this.active === 0) {
      this.idleTimer = setTimeout(() => void this.close(), BROWSER_IDLE_MS)
      this.idleTimer.unref()
    }
  }

  private async getBrowser(): Promise<Browser> {
    if (!this.browser) {
      process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(SERVER_ROOT, '.playwright')
      // Software rendering in the browser process: a server renders PDFs without a GPU.
      this.browser = import('playwright-core').then(({ chromium }) => chromium.launch({ headless: true, args: ['--disable-gpu', '--in-process-gpu'] }))
      this.browser.catch(() => (this.browser = null))
    }
    const browser = await this.browser
    if (!browser.isConnected()) {
      this.browser = null
      return this.getBrowser()
    }
    return browser
  }

  async render(input: RenderInput): Promise<RenderResult> {
    const browser = await this.getBrowser()
    const context = await browser.newContext({ viewport: { width: 794, height: 1123 }, locale: input.lang === 'th' ? 'th-TH' : 'en-GB', timezoneId: 'Asia/Bangkok' })
    try {
      return await withTimeout(this.renderIn(context, input), RENDER_TIMEOUT_MS, () => void context.close())
    } finally {
      await context.close().catch(() => undefined)
    }
  }

  private async renderIn(context: BrowserContext, input: RenderInput): Promise<RenderResult> {
    const source = webSource()
    // Vite's dev client opens an HMR websocket; keep it open and silent (no
    // server behind it), so the page never reloads itself.
    await context.routeWebSocket(/.*/, () => undefined)
    await context.route('**/*', async (route) => {
      const request = route.request()
      const decision = decideRequest(request.method(), request.url())
      if (decision === 'abort') return route.abort('blockedbyclient')
      const url = new URL(request.url())
      if (decision === 'api') return forward(route, `${input.apiBase}${url.pathname}${url.search}`, { cookie: input.sessionCookie, accept: 'application/json' })
      if ('origin' in source) return forward(route, `${source.origin}${url.pathname}${url.search}`, { accept: request.headers().accept ?? '*/*' })
      return serveFromDir(route, source.dir, url.pathname)
    })

    const page = await context.newPage()
    // The page's own language for this report; its saved setting is not used.
    await page.addInitScript(`window.localStorage.setItem('go-space:language', ${JSON.stringify(input.lang)})`)
    await page.goto(`${REPORT_ORIGIN}${printPath(input)}`, { waitUntil: 'load', timeout: PAGE_LOAD_TIMEOUT_MS })
    // Set by the print page once every figure, map and font is loaded (or on error).
    await page.waitForFunction("document.documentElement.dataset.reportReady === 'true' || Boolean(document.documentElement.dataset.reportError)", undefined, {
      timeout: READY_TIMEOUT_MS,
    })
    const error = await page.evaluate<string | null>('document.documentElement.dataset.reportError ?? null')
    if (error) throw new ReportPageError(error)
    await page.emulateMedia({ media: 'print' })
    const pdf = await withTimeout(page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true }), PDF_TIMEOUT_MS, () => undefined)
    return { pdf, pages: countPdfPages(pdf) }
  }

  async close(): Promise<void> {
    const pending = this.browser
    this.browser = null
    if (pending) await pending.then((b) => b.close()).catch(() => undefined)
  }
}
