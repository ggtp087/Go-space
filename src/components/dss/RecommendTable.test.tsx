// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RecommendNotes, RecommendTable } from './RecommendTable'
import { LanguageProvider } from '../../i18n/LanguageProvider'
import { CITY_FIXTURE, SUBDISTRICT_FIXTURE } from '../../data/dssRecommendFixture.test-data'
import type { RecommendationsResponse } from '../../data/dssRecommend'

function renderTable(data: RecommendationsResponse, language: 'en' | 'th') {
  window.localStorage.setItem('go-space:language', language)
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <RecommendNotes data={data} />
        <RecommendTable data={data} />
      </LanguageProvider>
    </MemoryRouter>,
  )
}

const row = (rank: number) => document.querySelector(`[data-rank="${rank}"]`) as HTMLElement

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanup())

describe('recommended sites table', () => {
  it('shows the citywide sites with their sub-district label and cumulative figures (EN)', () => {
    renderTable(CITY_FIXTURE, 'en')
    expect(screen.getByText('Sites with population potential; land availability not checked')).toBeTruthy()
    expect(document.querySelector('[data-rec-assumed]')?.textContent).toBe('Assumed park size 1,110 m²')
    expect(document.querySelector('[data-rec-cumulative]')?.textContent).toBe('Before → after, if built in this order')
    expect(row(1).querySelector('[data-label]')?.getAttribute('data-label')).toBe('none')
    expect(row(1).textContent).toContain('Access 40% or more')
    expect(row(2).querySelector('[data-label]')?.getAttribute('data-label')).toBe('few_ops')
    expect(row(1).querySelector('[data-rec-people]')?.textContent).toBe('+7,648 people')
    expect(row(1).textContent).toContain('102 of them in neighbouring sub-districts')
    expect(row(2).textContent).not.toContain('neighbouring')
    expect(row(1).querySelector('[data-rec-access]')?.textContent).toBe('49.3% → 63.2%')
    expect(row(1).textContent).toContain('31.36% → 31.50%')
    expect(row(1).textContent).toContain('1.23% → 1.25%')
    expect(row(1).querySelector('a')?.getAttribute('href')).toBe('/dss/subdistrict/990101')
  })

  it('uses the Thai text, and leaves out the sub-district columns in a sub-district list', () => {
    renderTable(SUBDISTRICT_FIXTURE, 'th')
    expect(screen.getByText('จุดที่มีศักยภาพด้านประชากร ยังไม่ได้ตรวจสอบที่ดินจริง')).toBeTruthy()
    expect(document.querySelector('[data-rec-cumulative]')?.textContent).toBe('ก่อน → หลัง หากสร้างตามลำดับนี้')
    expect(row(1).querySelector('[data-rec-people]')?.textContent).toBe('+3,000 คน')
    expect(row(1).querySelector('[data-label]')).toBeNull()
    expect(row(1).querySelector('a')).toBeNull()
  })
})
