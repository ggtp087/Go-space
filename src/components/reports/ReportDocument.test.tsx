// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { loadApiStore } from '../../data/api/store'
import { DSS_FIXTURE } from '../../data/dssFixture.test-data'
import { ALERTS_FIXTURE } from '../../data/dssChangeFixture.test-data'
import { CITY_FIXTURE, SUBDISTRICT_FIXTURE } from '../../data/dssRecommendFixture.test-data'
import { TARGETS_BANGKOK_FIXTURE, TARGETS_SUBDISTRICT_FIXTURE } from '../../data/dssTargetsFixture.test-data'
import { reportSections, type ReportParams } from '../../data/reports'
import { REPORT_YEARS, reportAggregates, reportResults } from '../../data/reportsFixture.test-data'
import { DISTRICT_PRIORITY_FIXTURE, DISTRICT_RECS_FIXTURE } from '../../data/dssDistrictFixture.test-data'
import { FixedLanguageProvider } from '../../i18n/LanguageProvider'

// Leaflet does not lay out in jsdom: the map is a stub that reports ready.
vi.mock('./ReportMap', () => ({
  ReportMap: ({ onReady }: { onReady: () => void }) => {
    useEffect(() => onReady(), [onReady])
    return <div data-testid="report-map" />
  },
}))

const { ReportDocument } = await import('./ReportDocument')

const PRIORITY = {
  ...DSS_FIXTURE,
  rows: [...DSS_FIXTURE.rows, { ...DSS_FIXTURE.rows[0], rank: 50, subdistrict_code: '101704', subdistrict_name_en: 'Sam Sen Nok', district_code: '1017' }],
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

beforeAll(async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = new URL(url, 'http://test')
      const q = (k: string) => u.searchParams.get(k) ?? ''
      if (u.pathname === '/api/years') return json(200, REPORT_YEARS)
      if (u.pathname === '/api/results') return json(200, reportResults(Number(q('year')), q('level')))
      if (u.pathname === '/api/reports/aggregates') {
        if (q('area') === '1026' && q('year') === '2024') return json(500, { error: 'Gap grid not computed' })
        const level = q('area') === 'bangkok' ? 'bangkok' : q('area').length === 4 ? 'district' : 'subdistrict'
        return json(200, reportAggregates(q('area'), Number(q('year')), level))
      }
      if (u.pathname === '/api/dss/priority') return json(200, q('level') === 'district' ? DISTRICT_PRIORITY_FIXTURE : PRIORITY)
      if (u.pathname === '/api/dss/targets') return json(200, q('area') === 'bangkok' ? TARGETS_BANGKOK_FIXTURE : TARGETS_SUBDISTRICT_FIXTURE)
      if (u.pathname === '/api/dss/alerts') return json(200, ALERTS_FIXTURE)
      if (u.pathname === '/api/dss/recommendations') return json(200, q('scope') === 'district' ? DISTRICT_RECS_FIXTURE : q('scope') === 'subdistrict' ? SUBDISTRICT_FIXTURE : CITY_FIXTURE)
      if (u.pathname === '/api/ops' || u.pathname === '/api/service-areas') return json(200, { type: 'FeatureCollection', features: [] })
      return json(404, { error: 'Not found' })
    }),
  )
  await loadApiStore()
})

afterEach(() => cleanup())

const GENERATED = new Date('2026-12-21T05:00:00Z')

function renderReport(params: ReportParams) {
  return render(
    <FixedLanguageProvider language={params.lang}>
      <ReportDocument params={params} generatedAt={GENERATED} />
    </FixedLanguageProvider>,
  )
}

const q = (selector: string) => document.querySelector(selector)
const ready = () => waitFor(() => expect(document.documentElement.dataset.reportReady).toBe('true'))

describe('report document', () => {
  it('a sub-district (EN): the sections in order, Dashboard formatting, the 2025-only sites note, and the ready signal', async () => {
    renderReport({ scope: 'subdistrict', code: '101704', year: 2024, lang: 'en' })
    await ready()
    expect([...document.querySelectorAll('[data-report-section]')].map((s) => s.getAttribute('data-report-section'))).toEqual(reportSections('subdistrict'))
    expect(q('h1')!.textContent).toBe('Open Public Space Accessibility Report')
    expect(q('.report-area')!.textContent).toBe('Sam Sen Nok sub-district, Huai Khwang district')
    expect(q('.report-meta')!.textContent).toBe('Analysis year 2024 · Generated 21 December 2026')
    expect(q('[data-kpi="accessibility"] .report-kpi-value')!.textContent).toMatch(/^\d+\.\d%$/)
    expect(q('[data-kpi="opsShare"] .report-kpi-value')!.textContent).toMatch(/^\d+\.\d\d%$/)
    expect(q('[data-kpi="totalArea"] .report-kpi-value')!.textContent).toBe('5.35 km²')
    expect(q('[data-sites-only-year]')!.textContent).toBe('Recommended sites are computed for 2025 only, so this report for 2024 has none.')
    expect(q('[data-report-alert]')!.textContent).toContain('People without access increased by 1,757')
    expect(q('[data-report-section="priority"]')!.textContent).toContain('Priority rank 50 of 5 sub-districts')
    // Advisor feedback (v1.0-rc4): words, not red or green, for the direction of a change.
    expect(q('[data-report-alert]')!.textContent).toMatch(/^Increase in people without access Worse: People without access increased by 1,757/)
    expect(q('[data-report-alert] [data-verdict="worse"]')!.className).toBe('report-verdict')
    const change = q('.report-change')!
    expect([...change.querySelectorAll('tbody tr td:last-child')].every((td) => td.querySelector('[data-verdict]') || td.textContent === '0')).toBe(true)
    expect(document.querySelector('.report')!.innerHTML).not.toMatch(/(?<![\w:-])(text|bg)-(red|green)-\d+/)
    expect(q('[data-report-section="method"] [data-definition="people-without-access"]')!.textContent).toBe(
      'People without access = residents living farther than a 400 m walk from any open public space (total population minus population with access).',
    )
    expect(document.body.textContent).not.toMatch(/\b(rose|rising)\b/i)
  })

  it('Thai: header, the page rules with the credit and "หน้า n จาก N", and Buddhist-era dates', async () => {
    renderReport({ scope: 'subdistrict', code: '101704', year: 2025, lang: 'th' })
    await ready()
    expect(q('h1')!.textContent).toBe('รายงานการเข้าถึงพื้นที่เปิดโล่งสาธารณะ')
    expect(q('.report-area')!.textContent).toBe('แขวงสามเสนนอก เขตห้วยขวาง')
    expect(q('.report-meta')!.textContent).toBe('ปีที่วิเคราะห์ 2568 · สร้างเมื่อ 21 ธันวาคม 2569')
    const css = q('.report style')!.textContent!
    expect(css).toContain('size: A4 portrait')
    expect(css).toContain('"Senior Project · คณะเทคโนโลยีสารสนเทศและการสื่อสาร มหาวิทยาลัยมหิดล"')
    expect(css).toContain('"หน้า " counter(page) " จาก " counter(pages)')
    expect(css).toContain('"GO SPAce · แขวงสามเสนนอก เขตห้วยขวาง · 2568"')
  })

  it('Bangkok 2025: districts with the highest and lowest access, top 10 priority, top 20 sites and the alerts', async () => {
    renderReport({ scope: 'bangkok', code: 'bangkok', year: 2025, lang: 'en' })
    await ready()
    expect([...document.querySelectorAll('[data-report-section]')].map((s) => s.getAttribute('data-report-section'))).toEqual(reportSections('bangkok'))
    expect(q('[data-report-section="comparison"]')!.textContent).toContain('Districts with the highest and lowest access, 2025')
    expect(q('[data-report-section="topPriority"] tbody')!.children).toHaveLength(PRIORITY.rows.length)
    expect(q('[data-report-section="sites"] tbody')!.children).toHaveLength(CITY_FIXTURE.sites.length)
    expect(q('[data-report-section="alerts"] tbody')!.children).toHaveLength(ALERTS_FIXTURE.alerts.length)
    expect(q('[data-report-alert]')).toBeNull() // the alert rule is per sub-district
    // "Sub-district (district)" stays on one line; the cause sentence wraps.
    expect(q('[data-report-section="alerts"] tbody td')!.className).toBe('nowrap')
    expect(q('[data-report-section="topPriority"] tbody td:nth-child(2)')!.className).toBe('nowrap')
    expect(q('[data-report-section="sites"] tbody td:nth-child(2)')!.className).toBe('nowrap')
  })

  it('a district: its priority rank and label with its sub-districts\' labels, its own top 5, the path to the target, its alert status', async () => {
    renderReport({ scope: 'district', code: '1017', year: 2025, lang: 'en' })
    await ready()
    expect([...document.querySelectorAll('[data-report-section]')].map((s) => s.getAttribute('data-report-section'))).toEqual(reportSections('district'))
    const priority = q('[data-report-section="priority"]')!.textContent
    expect(priority).toContain('Priority rank 25 of 3 districts (most people without access first)')
    expect(priority).toContain('Label: OPS present, hard to reach')
    expect(priority).toContain('Its sub-districts: 1 Few OPS · 1 OPS present, hard to reach · 1 access 40% or more')
    const sites = q('[data-report-section="sites"]')!
    expect(sites.textContent).toContain('Top 5 sites in this district (picked for the most people gained inside the district)')
    expect(sites.querySelectorAll('tbody tr')).toHaveLength(2)
    expect(sites.querySelector('tbody tr')!.textContent).toContain('+4,334 people')
    expect(q('[data-report-section="target"]')!.textContent).toContain('Path to the access target')
    expect(q('[data-report-no-alert]')!.textContent).toBe('The district did not reach the district threshold (1,000 people) in 2025.')
    // Its sub-districts' alerts keep the sub-district threshold (500).
    expect(q('[data-report-section="alerts"]')!.textContent).toContain('Sub-districts of this district where people without access increased by 500 or more')
    expect(q('[data-report-section="subdistricts"] h2')!.textContent).toBe('Sub-districts of Huai Khwang')
    expect([...q('[data-report-section="subdistricts"] tbody')!.children].map((r) => r.firstElementChild!.textContent)).toEqual(['Sam Sen Nok'])
    expect(q('[data-report-section="subdistricts"] tbody td')!.className).toBe('nowrap')
  })

  it('reports an error instead of a half-empty PDF when a figure cannot be loaded', async () => {
    renderReport({ scope: 'district', code: '1026', year: 2024, lang: 'en' })
    await waitFor(() => expect(document.documentElement.dataset.reportError).toBeTruthy())
    expect(document.documentElement.dataset.reportReady).toBeUndefined()
    expect(q('[role="alert"]')!.textContent).toBe('The report could not load its data.')
  })

  it('names no owner or publisher: the title, header, page header and footer never mention CPUD or BMA (the data sources line may)', async () => {
    const publisher = /CPUD|BMA|Bangkok Metropolitan Administration|City Planning|กทม|สำนักการวางผัง|ผังเมือง/
    for (const params of [
      { scope: 'subdistrict', code: '101704', year: 2025 },
      { scope: 'district', code: '1017', year: 2025 },
      { scope: 'bangkok', code: 'bangkok', year: 2025 },
    ] as const) {
      for (const lang of ['en', 'th'] as const) {
        renderReport({ ...params, lang })
        await ready()
        const title = q('title')?.textContent ?? ''
        expect(`${title} ${q('.report-head')!.textContent} ${q('.report style')!.textContent}`).not.toMatch(publisher)
        // The data sources line does name the BMA, as a source.
        expect(q('.report-method')!.textContent).toMatch(/BMA|กทม/)
        cleanup()
      }
    }
  })
})
