import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { extractText, getDocumentProxy } from 'unpdf'
import { createApp } from '../src/app.js'
import { appPool, pool } from '../src/db.js'
import { PlaywrightReportRenderer } from '../src/report/renderer.js'
import { signedSessionCookie } from './helpers.js'

// PDF smoke test: real headless Chromium renders the built web app (dist/)
// against this API on a spare port. Calls the renderer directly (not the
// endpoint), so no activity-log row is written. Skipped, with the reason,
// when the browser or the build is missing.

const BROWSERS = fileURLToPath(new URL('../.playwright', import.meta.url))
const DIST_INDEX = fileURLToPath(new URL('../../dist/index.html', import.meta.url))
const hasBrowser = existsSync(BROWSERS) && readdirSync(BROWSERS).some((d) => d.startsWith('chromium'))
const hasDist = existsSync(DIST_INDEX)
const skipReason = !hasBrowser ? 'no browser: run `npm --prefix server run browsers:install`' : !hasDist ? 'no web build: run `npm run build`' : null
if (skipReason) console.warn(`[reportPdf.test] skipped — ${skipReason}`)

const renderer = new PlaywrightReportRenderer()
let server: Server
let apiBase = ''
let sessionCookie = ''

beforeAll(async () => {
  if (skipReason) return
  delete process.env.REPORT_WEB_ORIGIN
  sessionCookie = await signedSessionCookie()
  server = createApp({ reportRenderer: renderer }).listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  apiBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await renderer.close()
  if (server) await new Promise((resolve) => server.close(resolve))
  await pool.end()
  await appPool.end()
})

async function render(scope: 'subdistrict' | 'district' | 'bangkok', code: string, year: number, lang: 'en' | 'th') {
  const started = performance.now()
  const { pdf, pages } = await renderer.render({ scope, code, year, lang, sessionCookie, apiBase })
  const doc = await getDocumentProxy(new Uint8Array(pdf))
  const { text } = await extractText(doc, { mergePages: false })
  // REPORT_PDF_OUT=<dir>: keep the PDFs to look at them.
  if (process.env.REPORT_PDF_OUT) writeFileSync(path.join(process.env.REPORT_PDF_OUT, `GO-SPAce_${scope}_${code}_${year}_${lang}.pdf`), pdf)
  const raw = pdf.toString('latin1')
  const fonts = [...new Set([...raw.matchAll(/\/BaseFont\s*\/(?:[A-Z]{6}\+)?([A-Za-z0-9-]+)/g)].map((m) => m[1]))]
  console.info(`[reportPdf] ${scope} ${code} ${year} ${lang}: ${doc.numPages} pages, ${Math.round(pdf.length / 1024)} kB, ${(performance.now() - started).toFixed(0)} ms; fonts ${fonts.join(', ')}`)
  return { pdf, pages, numPages: doc.numPages, text, fonts }
}

/**
 * Text as pdf.js extracts it, made comparable: NFKC (ำ comes out as ํ + า),
 * no spaces, and without Thai marks above the line. Chromium maps the font's
 * shifted mark glyphs (a vowel or tone mark moved left after ป ฝ ฟ, or a tone
 * mark raised over an upper vowel; OpenType "calt") to no character, so
 * pdf.js returns U+0000 for them; Poppler (pdftotext) recovers them. The
 * shifting is kept because without it those marks collide with the letter.
 */
const UPPER_MARKS = /[\u0E31\u0E34-\u0E37\u0E47-\u0E4E]/g
const NUL = String.fromCharCode(0)
const comparable = (s: string) => s.normalize('NFKC').replaceAll(NUL, '').replace(/\s+/g, '').replace(UPPER_MARKS, '')
const unmapped = (pages: string[]) => pages.join('').split(NUL).length - 1

describe.skipIf(skipReason !== null)('PDF report (headless Chromium)', () => {
  it('Sam Sen Nok 2019 in Thai: A4, extractable Thai text, embedded IBM Plex Sans Thai, footer on every page', async () => {
    const r = await render('subdistrict', '101704', 2019, 'th')
    expect(r.pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(r.numPages).toBe(r.pages)
    expect(r.numPages).toBe(3)
    const all = comparable(r.text.join(' '))
    for (const phrase of ['รายงานการเข้าถึงพื้นที่เปิดโล่งสาธารณะ', 'แขวงสามเสนนอก เขตห้วยขวาง', 'ปีที่วิเคราะห์ 2562', 'คนที่เข้าไม่ถึงเพิ่มขึ้น 966 คน (29,798 → 30,764)', 'ลำดับความสำคัญที่ 50 จาก 180 แขวง'])
      expect(all).toContain(comparable(phrase))
    // Most Thai text comes out exactly, marks included.
    expect(r.text.join(' ')).toContain('แขวงสามเสนนอก เขตห้วยขวาง')
    expect(r.text.join(' ')).toContain('การเข้าถึง 13.9% → 13.9%')
    console.info(`[reportPdf] Thai marks pdf.js cannot map: ${unmapped(r.text)}`)
    r.text.forEach((page, i) => {
      expect(comparable(page)).toContain(comparable('Senior Project · คณะเทคโนโลยีสารสนเทศและการสื่อสาร มหาวิทยาลัยมหิดล'))
      expect(comparable(page)).toContain(comparable(`หน้า ${i + 1} จาก ${r.numPages}`))
    })
    expect(r.fonts.some((f) => f.startsWith('IBMPlexSansThai'))).toBe(true)
    expect(all).not.toContain('CPUD')
  }, 60_000)

  it('a district in 2025 in English', async () => {
    const r = await render('district', '1026', 2025, 'en')
    expect(r.numPages).toBe(3)
    const all = r.text.join(' ')
    expect(all).toContain('Din Daeng district')
    expect(all).toContain('Sub-districts of Din Daeng')
    expect(r.text.at(-1)).toContain(`Page ${r.numPages} of ${r.numPages}`)
  }, 60_000)

  it('Bangkok 2025 in English, and a year without recommended sites', async () => {
    const r = await render('bangkok', 'bangkok', 2025, 'en')
    expect(r.numPages).toBe(4)
    expect(r.text.join(' ')).toContain('Top 10 priority sub-districts')
    const older = await render('bangkok', 'bangkok', 2019, 'en')
    expect(older.text.join(' ')).toContain('Recommended sites are computed for 2025 only')
  }, 90_000)

  it('a sub-district in 2025 with its recommended sites and path to the target', async () => {
    const r = await render('subdistrict', '102107', 2025, 'en')
    const all = r.text.join(' ')
    expect(all).toContain('Samae Dam sub-district')
    expect(all).toContain('Path to the access target')
    expect(all).toContain('People gained')
    expect(r.numPages).toBeGreaterThanOrEqual(3)
  }, 60_000)
})
