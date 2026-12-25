import { describe, expect, it } from 'vitest'
import { ApiError } from './api/client'
import { downloadErrorKind, parseReportParams, reportFileName, reportPrintPath, reportSections } from './reports'
import { kpiDelta } from './kpiDelta'
import { cssString, formatGeneratedDate, reportAreaName, reportPageCss } from '../components/reports/reportText'
import { en, th, type Strings } from '../i18n/strings'

const thStrings = { ...en, reports: { ...en.reports, ...th.reports }, brand: { ...en.brand, ...th.brand }, dashboard: { ...en.dashboard, ...th.dashboard, kpi: { ...en.dashboard.kpi, ...th.dashboard?.kpi }, trend: { ...en.dashboard.trend, ...th.dashboard?.trend } } } as Strings
const YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]

describe('print route parameters', () => {
  it('accepts the three scopes and a known year and language', () => {
    expect(parseReportParams(new URLSearchParams('scope=subdistrict&code=101704&year=2019&lang=th'), YEARS)).toEqual({ scope: 'subdistrict', code: '101704', year: 2019, lang: 'th' })
    expect(parseReportParams(new URLSearchParams('scope=district&code=1026&year=2025&lang=en'), YEARS)).toMatchObject({ scope: 'district', code: '1026' })
    expect(parseReportParams(new URLSearchParams('scope=bangkok&year=2025&lang=en'), YEARS)).toMatchObject({ code: 'bangkok' })
  })

  it.each(['scope=city&code=bangkok&year=2025&lang=en', 'scope=district&code=101704&year=2025&lang=en', 'scope=subdistrict&code=101704&year=2016&lang=en', 'scope=subdistrict&code=101704&year=2025&lang=fr', 'scope=subdistrict&year=2025&lang=en'])(
    'rejects %s',
    (query) => {
      expect(parseReportParams(new URLSearchParams(query), YEARS)).toBeNull()
    },
  )

  it('builds the print path and the file name (no user data)', () => {
    const p = { scope: 'district', code: '1026', year: 2025, lang: 'en' } as const
    expect(reportPrintPath(p)).toBe('/reports/print?scope=district&code=1026&year=2025&lang=en')
    expect(reportFileName(p)).toBe('GO-SPAce_district_1026_2025_en.pdf')
    expect(reportFileName({ scope: 'bangkok', code: 'bangkok', year: 2019, lang: 'th' })).toBe('GO-SPAce_bangkok_bangkok_2019_th.pdf')
  })
})

describe('sections per scope', () => {
  it('sub-district, district and Bangkok', () => {
    expect(reportSections('subdistrict')).toEqual(['keyFigures', 'map', 'comparison', 'priority', 'gap', 'target', 'sites', 'change', 'method'])
    expect(reportSections('district')).toEqual(['keyFigures', 'map', 'comparison', 'priority', 'gap', 'target', 'change', 'subdistricts', 'alerts', 'sites', 'method'])
    expect(reportSections('bangkok')).toEqual(['keyFigures', 'map', 'comparison', 'gap', 'target', 'change', 'topPriority', 'sites', 'alerts', 'method'])
  })
})

describe('download errors', () => {
  it('maps the server answer to a message', () => {
    expect(downloadErrorKind(new ApiError(503, 'busy'))).toBe('busy')
    expect(downloadErrorKind(new ApiError(429, 'limit'))).toBe('rateLimited')
    expect(downloadErrorKind(new ApiError(504, 'slow'))).toBe('timeout')
    expect(downloadErrorKind(new ApiError(401, 'signed out'))).toBe('session')
    expect(downloadErrorKind(new ApiError(500, 'x'))).toBe('failed')
    expect(downloadErrorKind(new TypeError('network'))).toBe('failed')
  })
})

describe('report text', () => {
  it('names the area in each language', () => {
    expect(reportAreaName('subdistrict', 'Sam Sen Nok', 'Huai Khwang', en)).toBe('Sam Sen Nok sub-district, Huai Khwang district')
    expect(reportAreaName('subdistrict', 'สามเสนนอก', 'ห้วยขวาง', thStrings)).toBe('แขวงสามเสนนอก เขตห้วยขวาง')
    expect(reportAreaName('district', 'ดินแดง', null, thStrings)).toBe('เขตดินแดง')
    expect(reportAreaName('bangkok', 'Bangkok', null, en)).toBe('Bangkok')
  })

  it('dates the report in Bangkok time, Buddhist era in Thai', () => {
    const late = new Date('2026-12-31T18:30:00Z') // 1 January 2027, 01:30 in Bangkok
    expect(formatGeneratedDate(late, 'en')).toBe('1 January 2027')
    expect(formatGeneratedDate(late, 'th')).toBe('1 มกราคม 2570')
  })

  it('writes safe CSS strings for the page header and footer', () => {
    expect(cssString('a "quoted" \\ line\nnext')).toBe('"a \\"quoted\\" \\\\ line next"')
    const css = reportPageCss('Din Daeng district', 2025, 'en', en)
    expect(css).toContain('@top-left { content: "GO SPAce · Din Daeng district · 2025"')
    expect(css).toContain('@bottom-left { content: "Senior Project · Faculty of ICT, Mahidol University"')
    expect(css).toContain('"Page " counter(page) " of " counter(pages)')
  })
})

describe('KPI change from the previous year (Dashboard and report)', () => {
  it('uses the displayed values', () => {
    expect(kpiDelta('pp', 31.36, 31.25, 2024, en, 'en', 1)).toEqual({ arrow: '▲', text: '+0.1 percentage points from 2024' })
    expect(kpiDelta('pp', 0.7919, 0.7912, 2024, en, 'en', 2)).toEqual({ arrow: '–', text: 'No change' })
    expect(kpiDelta('people', 35_747.4, 34_625.2, 2018, en, 'en')).toEqual({ arrow: '▲', text: '+1,122 people from 2018' })
    expect(kpiDelta('places', 1_435, 1_407, 2024, en, 'en')).toEqual({ arrow: '▲', text: '+28 spaces from 2024' })
    expect(kpiDelta('area', 12_450_000, 12_350_000, 2024, en, 'en').text).toBe('+0.10 km² from 2024')
    expect(kpiDelta('people', 1_000, 1_001, 2024, thStrings, 'th')).toEqual({ arrow: '▼', text: '−1 คนจากปี 2567' })
  })
})
