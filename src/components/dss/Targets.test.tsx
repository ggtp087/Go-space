// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { TargetInput, TargetMeasureGrid, TargetPath, TargetsTable } from './Targets'
import { LanguageProvider } from '../../i18n/LanguageProvider'
import { TARGETS_BANGKOK_FIXTURE, TARGETS_SUBDISTRICT_FIXTURE } from '../../data/dssTargetsFixture.test-data'
import type { TargetsResponse } from '../../data/dssTargets'

function Where() {
  const location = useLocation()
  return <div data-testid="where">{location.pathname + location.search}</div>
}

function renderWith(ui: React.ReactNode, language: 'en' | 'th' = 'en') {
  window.localStorage.setItem('go-space:language', language)
  return render(
    <MemoryRouter initialEntries={['/dss']}>
      <LanguageProvider>
        <Routes>
          <Route path="*" element={<>{ui}<Where /></>} />
        </Routes>
      </LanguageProvider>
    </MemoryRouter>,
  )
}

const q = (selector: string) => document.querySelector(selector)
const withPath = (path: TargetsResponse['path'], target = 100): TargetsResponse => ({ ...TARGETS_SUBDISTRICT_FIXTURE, target_pct: target, path })

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanup())

describe('target measures', () => {
  it('shows the gap in points and people, 800 m access, m²/person with the note and citation (EN)', () => {
    renderWith(<TargetMeasureGrid data={TARGETS_BANGKOK_FIXTURE} measures={TARGETS_BANGKOK_FIXTURE.totals} />)
    expect(q('[data-people-needed]')!.textContent).toBe('6,000 more people need access')
    expect(q('[data-gap-points]')!.textContent).toBe('20.0 points below the target')
    expect(q('[data-access-800]')!.textContent).toBe('43.3%')
    expect(q('[data-sqm-per-person]')!.textContent).toBe('2.33 m²/person')
    const note = "Bangkok's targets measure public green space (the 50% target, counted by area within 400 m) and all green space (the 10 m² per person target); GO SPAce measures open public space, which also includes sports grounds and open spaces."
    expect(q('[data-measure="access"] [data-target-note]')!.textContent).toBe(note)
    expect(q('[data-measure="area"] [data-target-note]')!.textContent).toBe(note)
    expect(q('[data-citation]')!.textContent).toBe(
      "Target source: Green Bangkok 2030 project (BMA Environment Department), whose targets are public green space within 400 m covering at least 50% of Bangkok's area and 10 m² of green space per person by 2030. GO SPAce's default access target of 50% is adapted: it applies the same figure to the share of people within a 400 m walk of open public space.",
    )
  })

  it('says the target is reached instead of a gap', () => {
    const m = { ...TARGETS_BANGKOK_FIXTURE.totals, target_pct: 20, gap_pct_points: 0, people_needed: 0 }
    renderWith(<TargetMeasureGrid data={TARGETS_BANGKOK_FIXTURE} measures={m} />, 'th')
    expect(q('[data-target-met]')!.textContent).toBe('ถึงเป้าแล้ว')
    expect(q('[data-measure="area"] [data-target-note]')!.textContent).toBe(
      'เป้าของ กทม. วัดพื้นที่สาธารณะสีเขียว (เป้า 50% นับตามพื้นที่ในระยะ 400 เมตร) และพื้นที่สีเขียวทั้งหมด (เป้า 10 ตร.ม. ต่อคน) ส่วน GO SPAce วัดพื้นที่เปิดโล่งสาธารณะ ซึ่งรวมลานกีฬาและที่โล่งด้วย',
    )
    expect(q('[data-citation]')!.textContent).toBe(
      'ที่มาของเป้าหมาย: โครงการกรีน บางกอก 2030 (สำนักสิ่งแวดล้อม กรุงเทพมหานคร) ซึ่งตั้งเป้าให้พื้นที่สาธารณะสีเขียวในระยะ 400 เมตรครอบคลุมพื้นที่อย่างน้อยร้อยละ 50 ของกรุงเทพฯ และพื้นที่สีเขียว 10 ตารางเมตรต่อคน ภายในปี 2573 เป้าการเข้าถึงเริ่มต้น 50% ของ GO SPAce เป็นการปรับใช้ โดยนำตัวเลขเดียวกันมาใช้กับสัดส่วนประชากรที่อยู่ในระยะเดิน 400 เมตรจากพื้นที่เปิดโล่งสาธารณะ',
    )
  })
})

describe('path to the target', () => {
  const sites = [
    { rank: 1, people_gained: 600, subdistrict_access_after: 44 },
    { rank: 2, people_gained: 300, subdistrict_access_after: 46 },
  ]

  it('counts the sites needed when the list reaches the target', () => {
    renderWith(<TargetPath data={withPath({ available: true, label: 'few_ops', sites, sites_needed: 1, reached: true, reached_access_pct: 44, sites_available: 2 }, 42)} />)
    expect(q('[data-path-summary]')!.textContent).toBe('1 recommended site reaches 44.0% (target 42%).')
    expect(document.querySelectorAll('[data-path-step]')).toHaveLength(1)
    expect(q('[data-path-advice]')).toBeNull()
  })

  it('says how far the list gets, with the advice for hard-to-reach sub-districts (EN + TH)', () => {
    renderWith(<TargetPath data={TARGETS_SUBDISTRICT_FIXTURE} />)
    expect(q('[data-path-summary]')!.textContent).toBe('2 sites reach 46.0%; more sites are needed.')
    expect(document.querySelectorAll('[data-path-step]')).toHaveLength(2)
    expect(q('[data-path-advice]')!.textContent).toBe('OPS present, hard to reach: Add entrances or improve walking routes to existing spaces.')
    cleanup()
    renderWith(<TargetPath data={TARGETS_SUBDISTRICT_FIXTURE} />, 'th')
    expect(q('[data-path-summary]')!.textContent).toBe('สร้างครบ 2 จุดแนะนำ การเข้าถึงจะเป็น 46.0% ยังต้องมีจุดเพิ่มอีกจึงจะถึงเป้า')
  })

  it('handles an already-met target, no sites, and the hidden cases', () => {
    renderWith(<TargetPath data={withPath({ available: true, label: null, sites, sites_needed: 0, reached: true, reached_access_pct: 50, sites_available: 2 }, 40)} />)
    expect(q('[data-path-summary]')!.textContent).toBe('Already at or above the target; no new site is needed.')
    cleanup()
    renderWith(<TargetPath data={withPath({ available: true, label: 'few_ops', sites: [], sites_needed: null, reached: false, reached_access_pct: 10, sites_available: 0 })} />)
    expect(q('[data-path-summary]')!.textContent).toContain('No recommended sites here')
    cleanup()
    renderWith(<TargetPath data={withPath({ available: false, reason: 'year' })} />)
    expect(q('[data-path-hidden="year"]')!.textContent).toContain('computed for 2025 only')
  })
})

describe('target input', () => {
  it('applies valid values only (0-100, one decimal)', () => {
    const seen: number[] = []
    renderWith(<TargetInput value={50} onChange={(v) => seen.push(v)} />)
    expect(document.querySelector('[data-target-input]')!.nextElementSibling!.textContent).toBe('Default 50% (adapted from Green Bangkok 2030) · 0–100')
    const input = q('[data-target-input]') as HTMLInputElement
    for (const text of ['40', '101', 'abc', '62.5', '62.55']) fireEvent.change(input, { target: { value: text } })
    expect(seen).toEqual([40, 62.5])
    expect(input.getAttribute('aria-invalid')).toBe('true')
  })
})

describe('furthest-from-target list', () => {
  const order = () => [...document.querySelectorAll('[data-targets-table] tbody tr')].map((tr) => tr.getAttribute('data-code'))

  it('sorts by people still needed, then by any column, and opens the sub-district with the target', () => {
    renderWith(<TargetsTable data={TARGETS_BANGKOK_FIXTURE} target={40} />)
    expect(order()).toEqual(['990101', '990102', '990201'])
    fireEvent.click(q('[data-sort="ops_sqm_per_person"]')!)
    expect(order()).toEqual(['990102', '990201', '990101'])
    fireEvent.click(q('[data-sort="ops_sqm_per_person"]')!)
    expect(order()).toEqual(['990101', '990201', '990102'])
    fireEvent.click(q('[data-code="990201"]')!)
    expect(q('[data-testid="where"]')!.textContent).toBe('/dss/subdistrict/990201?target=40')
  })
})
