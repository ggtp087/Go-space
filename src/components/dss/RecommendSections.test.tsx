// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LanguageProvider } from '../../i18n/LanguageProvider'
import { SUBDISTRICT_FIXTURE } from '../../data/dssRecommendFixture.test-data'
import type { RecommendationsResponse } from '../../data/dssRecommend'

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock('../../data/dssRecommend', async (original) => ({
  ...(await original<typeof import('../../data/dssRecommend')>()),
  useRecommendations: () => ({ status: 'ready', data: state.data, retry: () => {} }),
}))
vi.mock('../../data/useSessionEndedOn401', () => ({ useSessionEndedOn401: () => {} }))
vi.mock('../../data/dssGap', () => ({ useGapGrid: () => ({ status: 'loading', retry: () => {} }) }))

const { SubdistrictRecommendations } = await import('./RecommendSections')

function renderSection(data: RecommendationsResponse, language: 'en' | 'th') {
  state.data = data
  window.localStorage.setItem('go-space:language', language)
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <SubdistrictRecommendations code="990202" name="Sub-district 990202" />
      </LanguageProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanup())

describe('sub-district recommendations', () => {
  it('says why there is no site when the sub-district has no critical cells (EN + TH)', () => {
    const none = { ...SUBDISTRICT_FIXTURE, critical_cells: 0, sites: [] }
    renderSection(none, 'en')
    expect(document.querySelector('[data-rec-empty]')?.textContent).toBe('No critical cells, so no site is recommended')
    expect(document.querySelector('[data-rec-table]')).toBeNull()
    cleanup()
    renderSection(none, 'th')
    expect(document.querySelector('[data-rec-empty]')?.textContent).toBe('ไม่มีกริดวิกฤต จึงไม่มีจุดแนะนำ')
  })

  it('fills every {year} in the subtitle (EN + TH)', () => {
    renderSection(SUBDISTRICT_FIXTURE, 'en')
    expect(document.body.textContent).toContain('Top 5 in this sub-district · 2025, over the walking-distance map of 2025')
    expect(document.body.textContent).not.toContain('{year}')
    cleanup()
    renderSection(SUBDISTRICT_FIXTURE, 'th')
    expect(document.body.textContent).toContain('5 จุดแรกในแขวงนี้ · ปี 2568 บนแผนที่ระยะเดินปี 2568')
    expect(document.body.textContent).not.toContain('{year}')
  })

  it('lists the sites with the note and assumed size', () => {
    renderSection(SUBDISTRICT_FIXTURE, 'en')
    expect(document.querySelector('[data-rec-empty]')).toBeNull()
    expect(document.querySelector('[data-rec-table="subdistrict"]')).toBeTruthy()
    expect(document.querySelector('[data-rec-notes]')?.textContent).toContain('land availability not checked')
    expect(document.querySelector('[data-rec-assumed]')?.textContent).toContain('1,110')
  })
})
