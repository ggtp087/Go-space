// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { PriorityView } from './DssPage'
import { LanguageProvider } from '../i18n/LanguageProvider'
import { DSS_FIXTURE } from '../data/dssFixture.test-data'

function DetailProbe() {
  return <p data-testid="detail">{useParams().code}</p>
}

function renderView(language: 'en' | 'th') {
  window.localStorage.setItem('go-space:language', language)
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={['/dss']}>
        <Routes>
          <Route path="/dss" element={<PriorityView data={DSS_FIXTURE} />} />
          <Route path="/dss/subdistrict/:code" element={<DetailProbe />} />
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  )
}

function bodyRows(): string[][] {
  return [...document.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent ?? ''))
}

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanup())

describe('DSS priority table', () => {
  it('lists sub-districts by people without access, with formats, rank by access %, label and advice (EN)', () => {
    renderView('en')
    expect(bodyRows()).toEqual([
      ['1', 'Samae Dam (Bang Khun Thian)', '124,381', '11.1%', '0.06%', '15', 'Few OPS', 'Look for sites for new open public space'],
      ['2', 'Bang Chan (Khlong Sam Wa)', '91,281', '8.7%', '0.06%', '10', 'Few OPS', 'Look for sites for new open public space'],
      ['4', 'Min Buri (Min Buri)', '78,426', '19.3%', '0.43%', '41', 'OPS present, hard to reach', 'Add entrances or improve walking routes to existing spaces'],
      ['120', 'Phra Borom Maha Ratchawang (Phra Nakhon)', '806', '88.0%', '10.28%', '170', 'Access 40% or more', '—'],
    ])
    expect([...document.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([
      'Rank', 'Sub-district (district)', 'People without access', 'Access %', 'Share of OPS %', 'Rank by access %', 'Label', 'Suggested action',
    ])
  })

  it('shows the summary cards: Bangkok and each label', () => {
    renderView('en')
    const card = (key: string) => document.querySelector(`[data-summary="${key}"]`)!.textContent
    expect(card('bangkok')).toBe('Bangkok: people without access3,651,347Access 31.4% · 180 sub-districts')
    expect(card('few_ops')).toBe('Few OPS64 sub-districts1,868,218 people without access')
    expect(card('hard_to_reach')).toBe('OPS present, hard to reach37 sub-districts1,226,236 people without access')
    expect(card('none')).toBe('Access 40% or more79 sub-districts556,893 people without access')
  })

  it('renders in Thai, with the Buddhist-era year and Thai labels and advice', () => {
    renderView('th')
    expect(bodyRows()[0]).toEqual(['1', 'แสมดำ (บางขุนเทียน)', '124,381', '11.1%', '0.06%', '15', 'OPS น้อย', 'หาพื้นที่สร้างพื้นที่เปิดโล่งสาธารณะใหม่'])
    expect(bodyRows()[2].slice(6)).toEqual(['มี OPS แต่เดินไม่ถึง', 'เพิ่มทางเข้าหรือปรับทางเดินไปยังพื้นที่ที่มีอยู่'])
    expect(bodyRows()[3][6]).toBe('เข้าถึงตั้งแต่ 40%')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('สรุป · 2568')
    expect(screen.getByText('แสดง 4 จาก 4 แขวง')).toBeTruthy()
  })

  it('puts the year median in the criteria tooltip', () => {
    renderView('en')
    fireEvent.click(screen.getByRole('button', { name: /Label criteria/ }))
    expect(screen.getByRole('tooltip').textContent).toContain('share of OPS below 0.29%, the median of the 180 sub-districts in 2025')
  })

  it('filters by district and by label', () => {
    renderView('en')
    fireEvent.change(screen.getByLabelText('District'), { target: { value: '1010' } })
    expect(bodyRows().map((r) => r[1])).toEqual(['Min Buri (Min Buri)'])
    fireEvent.change(screen.getByLabelText('District'), { target: { value: 'all' } })
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'few_ops' } })
    expect(bodyRows().map((r) => r[1])).toEqual(['Samae Dam (Bang Khun Thian)', 'Bang Chan (Khlong Sam Wa)'])
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'none' } })
    expect(bodyRows().map((r) => r[0])).toEqual(['120'])
    expect(screen.getByText('Showing 1 of 4 sub-districts')).toBeTruthy()
  })

  it('opens the sub-district page when a row is clicked', () => {
    renderView('en')
    fireEvent.click(within(document.querySelector('tbody tr[data-code="101001"]')!).getByText('78,426'))
    expect(screen.getByTestId('detail').textContent).toBe('101001')
  })
})
