// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { DistrictPriorityView, DistrictTargetsTable, LevelSwitch, SubdistrictLabelCounts } from './DistrictViews'
import { AlertsView } from './Change'
import { LanguageProvider } from '../../i18n/LanguageProvider'
import { useDssLevel } from '../../data/dssDistrict'
import { DISTRICT_ALERTS_FIXTURE, DISTRICT_PRIORITY_FIXTURE, TARGETS_BANGKOK_DISTRICTS_FIXTURE } from '../../data/dssDistrictFixture.test-data'

function Where() {
  const location = useLocation()
  return <div data-testid="where">{`${location.pathname}${location.search}`}</div>
}

function renderWith(ui: ReactNode, language: 'en' | 'th' = 'en', path = '/dss') {
  window.localStorage.setItem('go-space:language', language)
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>
        <Routes>
          <Route path="*" element={<>{ui}<Where /></>} />
        </Routes>
      </LanguageProvider>
    </MemoryRouter>,
  )
}

const q = (selector: string) => document.querySelector(selector)
const where = () => screen.getByTestId('where').textContent

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanup())

function LevelHarness() {
  const [level, setLevel] = useDssLevel()
  return <LevelSwitch value={level} onChange={setLevel} />
}

describe('level switch', () => {
  it('keeps the district level in the URL (?level=district) and drops it for the default (EN + TH labels)', () => {
    renderWith(<LevelHarness />, 'en', '/dss?tab=targets')
    fireEvent.click(screen.getByRole('button', { name: 'District' }))
    expect(where()).toBe('/dss?tab=targets&level=district')
    fireEvent.click(screen.getByRole('button', { name: 'Sub-district' }))
    expect(where()).toBe('/dss?tab=targets')
    cleanup()
    renderWith(<LevelHarness />, 'th')
    expect(screen.getByRole('group', { name: 'ระดับ' }).textContent).toContain('แขวงเขต')
  })
})

describe('district priority', () => {
  it('ranks the districts with their label and their sub-districts\' label counts; a row opens the district page (EN)', () => {
    renderWith(<DistrictPriorityView data={DISTRICT_PRIORITY_FIXTURE} />)
    expect(screen.getByRole('heading', { level: 3, name: 'Districts by people without access' })).toBeTruthy()
    const rows = document.querySelectorAll('[data-district-priority] tbody tr')
    expect(rows).toHaveLength(3)
    expect(rows[0].textContent).toContain('Khlong Sam Wa')
    expect(rows[0].querySelector('[data-label]')!.getAttribute('data-label')).toBe('few_ops')
    expect(rows[0].querySelector('[data-subdistrict-labels]')!.getAttribute('aria-label')).toBe(
      '4 sub-districts Few OPS, 1 OPS present but hard to reach, 0 access 40% or more',
    )
    expect(q('[data-summary="few_ops"]')!.textContent).toContain('18 districts')
    fireEvent.click(rows[1])
    expect(where()).toBe('/dss/district/1017')
  })

  it('filters by a label from its summary card, and reads in Thai', () => {
    renderWith(<DistrictPriorityView data={DISTRICT_PRIORITY_FIXTURE} />, 'th')
    fireEvent.click(q('[data-summary="none"]')!)
    expect(document.querySelectorAll('[data-district-priority] tbody tr')).toHaveLength(1)
    expect(screen.getByText('ดินแดง')).toBeTruthy()
    expect(q('[data-summary="few_ops"]')!.textContent).toContain('18 เขต')
    expect(q('[data-subdistrict-labels]')!.getAttribute('aria-label')).toBe('แขวงที่มี OPS น้อย 0 แขวง มี OPS แต่เดินไม่ถึง 0 แขวง เข้าถึงตั้งแต่ 40% 2 แขวง')
  })

  it('shows sub-district label counts in the label colours', () => {
    renderWith(<SubdistrictLabelCounts counts={{ few_ops: 2, hard_to_reach: 0, none: 3 }} />)
    expect([...q('[data-subdistrict-labels]')!.children].map((c) => c.textContent)).toEqual(['2', '0', '3'])
  })
})

describe('district targets', () => {
  it('lists the districts by people still needed; the ⓘ says why their sum exceeds Bangkok (EN + TH)', () => {
    renderWith(<DistrictTargetsTable data={TARGETS_BANGKOK_DISTRICTS_FIXTURE} target={50} />)
    const rows = document.querySelectorAll('[data-district-targets] tbody tr')
    expect([...rows].map((r) => r.getAttribute('data-code'))).toEqual(['1017', '1046', '1026'])
    fireEvent.click(screen.getByRole('button', { name: 'What is this for? Furthest from target' }))
    expect(document.body.textContent).toContain(
      "The people still needed in all districts add up to 10,000, more than Bangkok's 6,000: districts above the target do not offset those below.",
    )
    cleanup()
    renderWith(<DistrictTargetsTable data={TARGETS_BANGKOK_DISTRICTS_FIXTURE} target={50} />, 'th')
    fireEvent.click(screen.getByRole('button', { name: 'ใช้ทำอะไร? ห่างจากเป้ามากที่สุด' }))
    expect(document.body.textContent).toContain('จำนวนประชากรที่ยังต้องเข้าถึงเพิ่มของทุกเขตรวมกันได้ 10,000 คน มากกว่าของกรุงเทพฯ ทั้งเมือง (6,000 คน)')
  })
})

describe('district alerts', () => {
  it('uses the district title and threshold, and links to the district page', () => {
    renderWith(<AlertsView data={DISTRICT_ALERTS_FIXTURE} />)
    expect(screen.getByRole('heading', { level: 3, name: 'Districts where people without access increased by 1,000 or more' })).toBeTruthy()
    const row = q('[data-alerts-table] tbody tr')!
    expect(row.textContent).toContain('Nong Chok')
    expect(row.textContent).not.toContain('(Nong Chok)')
    expect(row.querySelector('[data-cause]')!.textContent).toContain('People without access increased by 2,441')
    fireEvent.click(row)
    expect(where()).toBe('/dss/district/1003')
  })

  it('the empty state names districts (TH)', () => {
    renderWith(<AlertsView data={{ ...DISTRICT_ALERTS_FIXTURE, alerts: [] }} />, 'th')
    expect(q('[data-alerts-empty="none"]')!.textContent).toBe('ปี 2568 ไม่มีเขตที่คนเข้าไม่ถึงเพิ่มขึ้นตั้งแต่ 1,000 คน')
  })
})
