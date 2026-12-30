// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AppRoutes } from './AppRoutes'
import { LanguageProvider } from './i18n/LanguageProvider'
import { AreaProvider } from './state/AreaProvider'
import { AuthProvider } from './state/AuthProvider'
import { ToastProvider } from './state/ToastProvider'
import type { ApiPosition, ApiUser } from './data/api/client'

// The Position list (migration 007, report 4.6 / Appendix D): exactly four
// positions. The register form offers them in the server's order (Other
// last), not re-sorted by id; the account page names the saved one.

/** As GET /api/positions answers: the four rows in dropdown order (ids 1, 65, 66, 9). */
const POSITIONS: ApiPosition[] = [
  { position_id: 1, name_en: 'Urban Planner', name_th: 'นักผังเมือง' },
  { position_id: 65, name_en: 'Urban Planning Analyst', name_th: 'นักวิเคราะห์ผังเมือง' },
  { position_id: 66, name_en: 'Spatial Data Analyst', name_th: 'นักวิเคราะห์ข้อมูลพื้นที่' },
  { position_id: 9, name_en: 'Other', name_th: 'อื่น ๆ' },
]
const DEPARTMENTS = [{ department_id: 1, name_en: 'Office of the Secretary', name_th: 'สำนักงานเลขานุการ' }]

/** An existing account whose saved position is Other (id 9, listed last). */
const USER: ApiUser = {
  user_id: 1,
  email: 'planner@example.test',
  first_name_th: 'ทดสอบ',
  last_name_th: 'ระบบ',
  first_name_en: 'Test',
  last_name_en: 'User',
  department_id: 1,
  position_id: 9,
}

function stubApi(signedIn: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
      if (url.startsWith('/api/auth/me')) return signedIn ? json(200, { user: USER }) : json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
      if (url.startsWith('/api/positions')) return json(200, POSITIONS)
      if (url.startsWith('/api/departments')) return json(200, DEPARTMENTS)
      if (url.startsWith('/api/years')) return json(200, { years: [{ year: 2025, analysis_id: 1, population_year: 2025 }], default_year: 2025 })
      if (url.startsWith('/api/results')) return json(200, { year: 2025, level: 'bangkok', rows: [] })
      return json(200, [])
    }),
  )
}

function renderAt(path: string, language: 'en' | 'th') {
  window.localStorage.setItem('go-space:language', language)
  return render(
    <LanguageProvider>
      <AreaProvider>
        <AuthProvider>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <AppRoutes />
            </MemoryRouter>
          </ToastProvider>
        </AuthProvider>
      </AreaProvider>
    </LanguageProvider>,
  )
}

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const optionTexts = (select: HTMLElement) => within(select).getAllByRole('option').map((o) => o.textContent)
const optionValues = (select: HTMLElement) => within(select).getAllByRole<HTMLOptionElement>('option').map((o) => o.value)

describe('register: Position list', () => {
  it('offers exactly the four positions, in order, Other last (EN)', async () => {
    stubApi(false)
    renderAt('/register', 'en')
    const select = await screen.findByRole('combobox', { name: 'Position' })
    await waitFor(() => expect(optionTexts(select)).toEqual(['Urban Planner', 'Urban Planning Analyst', 'Spatial Data Analyst', 'Other']))
    // The server's order is kept, not re-sorted by id (Other is id 9).
    expect(optionValues(select)).toEqual(['1', '65', '66', '9'])
    // Signed out the years are not loaded: no "NaN–NaN" year chip on the brand panel.
    expect(document.body.textContent).not.toContain('NaN')
    expect(document.querySelector('[data-years-badge]')).toBeNull()
  })

  it('offers exactly the four positions, in order, Other last (TH)', async () => {
    stubApi(false)
    renderAt('/register', 'th')
    const select = await screen.findByRole('combobox', { name: 'ตำแหน่ง' })
    await waitFor(() => expect(optionTexts(select)).toEqual(['นักผังเมือง', 'นักวิเคราะห์ผังเมือง', 'นักวิเคราะห์ข้อมูลพื้นที่', 'อื่น ๆ']))
    expect(optionValues(select)).toEqual(['1', '65', '66', '9'])
  })
})

describe('account: the saved position', () => {
  it('names it in the navbar and on the profile card (EN + TH)', async () => {
    stubApi(true)
    renderAt('/account', 'en')
    expect(await screen.findAllByText('Other', {}, { timeout: 5000 })).toHaveLength(2)
    cleanup()
    renderAt('/account', 'th')
    expect(await screen.findAllByText('อื่น ๆ', {}, { timeout: 5000 })).toHaveLength(2)
  }, 15_000)
})
