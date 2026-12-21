// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AlertsView, ChangeView } from './Change'
import { causeSentence } from './changeText'
import { LanguageProvider } from '../../i18n/LanguageProvider'
import { en, th, type Strings } from '../../i18n/strings'
import { displaySplit } from '../../data/dssChange'
import { ALERTS_FIXTURE, CHANGE_FIXTURE, GROWTH_NO_OPS, GROWTH_OUTPACED } from '../../data/dssChangeFixture.test-data'

const thStrings = { ...en, dss: { ...en.dss, ...th.dss } } as Strings

function Where() {
  const location = useLocation()
  return <div data-testid="where">{location.pathname}</div>
}

function renderWith(ui: ReactNode, language: 'en' | 'th' = 'en') {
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

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanup())

describe('cause sentence', () => {
  it('population grew while no new open public space reached them (EN + TH)', () => {
    expect(causeSentence(GROWTH_NO_OPS, en)).toBe(
      'People without access rose by 1,757 (84,029 → 85,786): population grew while no new open public space reached them; access stayed at 7.2%.',
    )
    expect(causeSentence(GROWTH_NO_OPS, thStrings)).toBe(
      'คนที่เข้าไม่ถึงเพิ่มขึ้น 1,757 คน (84,029 → 85,786): ประชากรเพิ่มขึ้นแต่ไม่มีพื้นที่เปิดโล่งสาธารณะใหม่ที่เข้าถึงได้ การเข้าถึงคงที่ที่ 7.2%',
    )
  })

  it('growth outpaced new spaces, and access moved', () => {
    expect(causeSentence(GROWTH_OUTPACED, en)).toBe(
      'People without access rose by 650 (10,000 → 10,650): population grew faster than new open public space could reach (new spaces reached 400 people); access went from 50.0% to 51.6%.',
    )
  })

  it('people moved outside the service area without total growth', () => {
    const shift = { ...GROWTH_NO_OPS, total_population_now: GROWTH_NO_OPS.total_population_prev - 10 }
    expect(causeSentence(shift, en)).toContain(': more people now live outside the service area;')
  })
})

describe('displayed split', () => {
  it('parts add up to the total shown, in points and people', () => {
    for (const c of [GROWTH_NO_OPS, GROWTH_OUTPACED, { ...GROWTH_OUTPACED, effect_ops: 2.04, access_now: 51.66 }]) {
      const s = displaySplit(c)
      expect(Math.round((s.opsPoints + s.populationPoints) * 10)).toBe(Math.round(s.totalPoints * 10))
      expect(s.opsPeople + s.populationPeople).toBe(s.totalPeople)
    }
    // 13.94% -> 18.66% (shown 13.9% -> 18.7%): total +4.7 from the raw change, so population stays 0.0
    expect(displaySplit({ ...GROWTH_OUTPACED, access_prev: 13.94, access_counterfactual: 18.66, access_now: 18.66, effect_ops: 4.72, effect_population: 0 })).toMatchObject({
      totalPoints: 4.7,
      opsPoints: 4.7,
      populationPoints: 0,
    })
    expect(displaySplit(GROWTH_OUTPACED)).toEqual({ totalPoints: 1.6, opsPoints: 2, populationPoints: -0.4, totalPeople: 650, opsPeople: -400, populationPeople: 1050 })
  })
})

describe('alerts list', () => {
  it('lists the alerts with the cause and opens the sub-district on click', () => {
    renderWith(<AlertsView data={ALERTS_FIXTURE} />)
    const rows = document.querySelectorAll('[data-alerts-table] tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('+1,757')
    expect(rows[0].querySelector('[data-cause]')!.textContent).toContain('no new open public space reached them')
    fireEvent.click(rows[1])
    expect(q('[data-testid="where"]')!.textContent).toBe('/dss/subdistrict/990102')
  })

  it('shows an empty state, and "no previous year" for the first year (EN + TH)', () => {
    renderWith(<AlertsView data={{ ...ALERTS_FIXTURE, year: 2025, previous_year: 2024, alerts: [] }} />)
    expect(q('[data-alerts-empty="none"]')!.textContent).toBe('No sub-district had 500 or more additional people without access in 2025.')
    cleanup()
    renderWith(<AlertsView data={{ ...ALERTS_FIXTURE, year: 2017, previous_year: null, alerts: [] }} />, 'th')
    expect(q('[data-alerts-empty="first-year"]')!.textContent).toBe('ไม่มีปีก่อนหน้า ปี 2560 เป็นปีแรกของข้อมูล จึงไม่มีการเปรียบเทียบ')
  })
})

describe('what changed since last year', () => {
  it('shows the split rows, the alert sentence and the 2022 note', () => {
    renderWith(<ChangeView data={CHANGE_FIXTURE} />)
    const row = (key: string) => [...q(`[data-change-row="${key}"]`)!.querySelectorAll('td')].map((td) => td.textContent)
    expect(row('ops')).toEqual(['From changes in open public space', '+2.0', '−400'])
    expect(row('population')).toEqual(['From population changes', '−0.4', '+1,050'])
    expect(row('total')).toEqual(['Total change', '+1.6', '+650'])
    expect(q('[data-change-alert]')!.textContent).toContain('People without access rose by 650')
    expect(q('[data-change-note]')!.textContent).toBe('In 2022 the change from open public space also includes spaces with no known opening year, which were given 2022.')
  })

  it('has no note outside 2022, and says when there is no previous year (TH)', () => {
    renderWith(<ChangeView data={{ ...CHANGE_FIXTURE, year: 2023, unknown_opening_year_note: false, change: { ...GROWTH_NO_OPS, alert: false } }} />, 'th')
    expect(q('[data-change-note]')).toBeNull()
    expect(q('[data-change-alert]')).toBeNull()
    expect(q('[data-change-row="ops"]')!.textContent).toContain('จากพื้นที่เปิดโล่งสาธารณะที่เปลี่ยนไป')
    cleanup()
    renderWith(<ChangeView data={{ ...CHANGE_FIXTURE, year: 2017, previous_year: null, change: null }} />, 'th')
    expect(q('[data-change-empty]')!.textContent).toBe('ไม่มีปีก่อนหน้า ข้อมูลการเปลี่ยนแปลงเริ่มที่ปี 2561')
  })
})
