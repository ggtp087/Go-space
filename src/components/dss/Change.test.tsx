// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AlertsView, ChangeView } from './Change'
import { causeSentence } from './changeText'
import { LanguageProvider } from '../../i18n/LanguageProvider'
import { en, th, type Strings } from '../../i18n/strings'
import { causeReason, displaySplit } from '../../data/dssChange'
import { formatPctNumber } from '../../lib/format'
import { ALERTS_FIXTURE, BANG_CHAN_2022, CHANGE_FIXTURE, GROWTH_NO_OPS, GROWTH_OUTPACED, SAM_SEN_NOK_2022 } from '../../data/dssChangeFixture.test-data'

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
      'People without access increased by 1,757 (84,029 → 85,786): population grew while no new open public space reached them; access stayed at 7.2%.',
    )
    expect(causeSentence(GROWTH_NO_OPS, thStrings)).toBe(
      'คนที่เข้าไม่ถึงเพิ่มขึ้น 1,757 คน (84,029 → 85,786): ประชากรเพิ่มขึ้นแต่ไม่มีพื้นที่เปิดโล่งสาธารณะใหม่ที่เข้าถึงได้ การเข้าถึงคงที่ที่ 7.2%',
    )
  })

  it('new open public space reached some people, but the population outside service areas grew by more (EN + TH)', () => {
    expect(causeSentence(GROWTH_OUTPACED, en)).toBe(
      'People without access increased by 650 (10,000 → 10,650): new open public space reached 400 people, but the population outside service areas grew by 1,050; access went from 50.0% to 51.6%.',
    )
    expect(causeSentence(GROWTH_OUTPACED, thStrings)).toBe(
      'คนที่เข้าไม่ถึงเพิ่มขึ้น 650 คน (10,000 → 10,650): พื้นที่เปิดโล่งสาธารณะใหม่ทำให้คนเข้าถึงได้ 400 คน แต่ประชากรนอกพื้นที่บริการเพิ่มขึ้น 1,050 คน การเข้าถึงเปลี่ยนจาก 50.0% เป็น 51.6%',
    )
  })

  it('Bang Chan 2022 (stored values): new OPS reached 133 people, outside grew by 1,157', () => {
    expect(causeReason(BANG_CHAN_2022)).toEqual({ reason: 'reached_but_outgrown', reachedByNewOps: 133, lostByOps: 0, populationOutsideGrowth: 1_157 })
    expect(causeSentence(BANG_CHAN_2022, en)).toBe(
      'People without access increased by 1,024 (89,407 → 90,431): new open public space reached 133 people, but the population outside service areas grew by 1,157; access went from 7.2% to 7.3%.',
    )
  })

  it('uses the reached variant even without total population growth', () => {
    expect(causeReason({ ...GROWTH_OUTPACED, total_population_now: GROWTH_OUTPACED.total_population_prev }).reason).toBe('reached_but_outgrown')
  })

  it('an OPS effect under half a person counts as none, as in the table', () => {
    expect(causeReason({ ...GROWTH_NO_OPS, effect_ops_people: -0.4 }).reason).toBe('no_ops')
  })

  it('open public space within reach shrank (EN + TH)', () => {
    const lost = { ...GROWTH_NO_OPS, effect_ops_people: 300, effect_population_people: 1_456.9 }
    expect(causeSentence(lost, en)).toContain(': open public space within reach shrank, leaving 300 more people without access;')
    expect(causeSentence(lost, thStrings)).toContain(': พื้นที่เปิดโล่งสาธารณะที่เข้าถึงได้ลดลง ทำให้คนเข้าไม่ถึงเพิ่มขึ้น 300 คน การเข้าถึง')
  })

  it('people moved outside the service area without total growth (EN + TH)', () => {
    const shift = { ...GROWTH_NO_OPS, total_population_now: GROWTH_NO_OPS.total_population_prev - 10 }
    expect(causeReason(shift).reason).toBe('shift')
    expect(causeSentence(shift, en)).toContain(': more people now live outside the service area;')
    expect(causeSentence(shift, thStrings)).toContain(': มีคนอาศัยอยู่นอกพื้นที่บริการมากขึ้น การเข้าถึง')
  })
})

describe('displayed split', () => {
  it('parts add up to the total shown, and the total is the difference of the displayed access values', () => {
    const cases = [GROWTH_NO_OPS, GROWTH_OUTPACED, SAM_SEN_NOK_2022, BANG_CHAN_2022]
    for (let i = 0; i < 200; i++) {
      const prev = (i * 7.31) % 100
      const now = Math.min(100, prev + ((i * 3.77) % 9) - 2)
      const ops = Math.max(0, now - prev) * ((i % 5) / 4)
      cases.push({ ...GROWTH_NO_OPS, access_prev: prev, access_now: now, effect_ops: ops, effect_population: now - prev - ops, effect_ops_people: -i * 1.37 })
    }
    for (const c of cases) {
      const s = displaySplit(c)
      const shown = Number(formatPctNumber(c.access_now, 1)) - Number(formatPctNumber(c.access_prev, 1))
      expect(Math.round(s.totalPoints * 10)).toBe(Math.round(shown * 10))
      expect(Math.round((s.opsPoints + s.populationPoints) * 10)).toBe(Math.round(s.totalPoints * 10))
      expect(s.opsPeople + s.populationPeople).toBe(s.totalPeople)
      expect(s.totalPeople).toBe(Math.round(c.people_without_now) - Math.round(c.people_without_prev))
    }
  })

  it('Sam Sen Nok 2022 (stored values): 13.9% → 18.7% gives total +4.8 = OPS +4.7 + population +0.1', () => {
    expect(displaySplit(SAM_SEN_NOK_2022)).toEqual({ totalPoints: 4.8, opsPoints: 4.7, populationPoints: 0.1, totalPeople: -1_590, opsPeople: -1_665, populationPeople: 75 })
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
    expect(row('ops')).toEqual(['From changes in open public space', '+2.0', '−400Better'])
    expect(row('population')).toEqual(['From population changes', '−0.4', '+1,050Worse'])
    expect(row('total')).toEqual(['Total change', '+1.6', '+650Worse'])
    expect(q('[data-change-alert]')!.textContent).toContain('People without access increased by 650')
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

// Advisor feedback (v1.0-rc4): an increase in people without access is shown
// in the neutral text colour with a "Worse" / "Better" word badge (a red
// "+638" reads as a negative value), worded "increased", with the definition.
describe('increase wording, neutral colours and the definition', () => {
  // Colour classes on the content (hover / focus colours of links and buttons are not number colours).
  const COLOURED = /(?<![\w:-])(text|bg|border)-(red|green|rose|emerald|accent)-\d+/

  it('the alerts list: neutral number with a Worse badge, "Increase" column, definition under the title and in the ⓘ (EN)', () => {
    renderWith(<AlertsView data={ALERTS_FIXTURE} />)
    const card = q('[data-alerts-table]')!.closest('.rounded-\\[14px\\]')!
    expect(card.innerHTML).not.toMatch(COLOURED)
    const rise = q('[data-alerts-table] tbody tr [data-rise]')!
    expect(rise.textContent).toBe('+1,757Worse')
    expect(rise.querySelector('[data-verdict="worse"]')).toBeTruthy()
    expect([...document.querySelectorAll('[data-alerts-table] th')].map((th) => th.textContent)).toContain('Increase')
    expect(q('h3')!.textContent).toBe('Sub-districts where people without access increased by 500 or more')
    const definition = 'People without access = residents living farther than a 400 m walk from any open public space (total population minus population with access).'
    expect(q('[data-definition="people-without-access"]')!.textContent).toBe(definition)
    fireEvent.click(document.querySelector('button[aria-label^="What is this for?"]')!)
    expect(document.body.textContent).toContain(`${definition} A sub-district is listed when its people without access, counted as whole people, increased by 500 or more`)
  })

  it('the alerts list and the change block in Thai: แย่ลง / ดีขึ้น and the Thai definition', () => {
    renderWith(<AlertsView data={ALERTS_FIXTURE} />, 'th')
    expect(q('[data-alerts-table] tbody tr [data-rise]')!.textContent).toBe('+1,757แย่ลง')
    expect(q('[data-definition="people-without-access"]')!.textContent).toBe(
      'คนที่เข้าไม่ถึง = ประชากรที่อยู่ไกลเกินระยะเดิน 400 เมตรจากพื้นที่เปิดโล่งสาธารณะ (ประชากรทั้งหมด ลบ ประชากรที่เข้าถึง)',
    )
    cleanup()
    renderWith(<ChangeView data={CHANGE_FIXTURE} />, 'th')
    expect(q('[data-change-row="ops"] [data-verdict]')!.textContent).toBe('ดีขึ้น')
    expect(q('[data-change-row="total"] [data-verdict]')!.textContent).toBe('แย่ลง')
  })

  it('the change block: no red or green, the alert box is neutral and says Worse; no badge for no change', () => {
    renderWith(<ChangeView data={CHANGE_FIXTURE} />)
    const card = q('[data-change-table]')!.closest('.rounded-\\[14px\\]')!
    expect(card.innerHTML).not.toMatch(COLOURED)
    expect(q('[data-change-alert]')!.textContent).toMatch(/^Increase in people without access\s*Worse\s*People without access increased by 650 \(10,000 → 10,650\)/)
    cleanup()
    renderWith(<ChangeView data={{ ...CHANGE_FIXTURE, change: { ...GROWTH_OUTPACED, people_without_now: GROWTH_OUTPACED.people_without_prev, effect_ops_people: 0, effect_population_people: 0, rise: 0, alert: false } }} />)
    expect(q('[data-change-row="total"] [data-verdict]')).toBeNull()
  })

  it('guard: no English string says "rose", "rise" or "rising" (the alert strings most of all)', () => {
    const words = /\b(rose|rises?|risen|rising)\b/i
    const feature = [
      en.dss.tabAlerts, en.dss.alTitle, en.dss.alTitleDistrict, en.dss.alSubtitle, en.dss.alColRise, en.dss.alCause, en.dss.alInfoAnswers,
      en.dss.alEmpty, en.dss.alEmptyDistrict, en.dss.chAlertLabel, en.reports.secAlerts, en.reports.alertsInDistrict, en.reports.colAlert, en.reports.methodThresholds,
    ]
    const strip = (text: string) => text.replace(/\{[a-z_]+\}/gi, '')
    for (const text of feature) expect(strip(text)).not.toMatch(words)
    const all: string[] = []
    const walk = (value: unknown) => {
      if (typeof value === 'string') all.push(value)
      else if (value && typeof value === 'object') Object.values(value).forEach(walk)
    }
    walk(en)
    expect(all.map(strip).filter((text) => words.test(text))).toEqual([])
  })
})
