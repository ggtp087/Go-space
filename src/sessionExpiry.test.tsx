// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AppRoutes } from './AppRoutes'
import { LanguageProvider } from './i18n/LanguageProvider'
import { AreaProvider } from './state/AreaProvider'
import { AuthProvider } from './state/AuthProvider'
import { ALERTS_FIXTURE } from './data/dssChangeFixture.test-data'
import { DSS_FIXTURE } from './data/dssFixture.test-data'

// Every /api route outside sign-in needs a session; any 401 from one of them
// means the session ended: back to /login with the return path and a short
// message (EN + TH), and no loop on the sign-in page. Each test answers 401
// on a request no earlier test made (the data caches live for the whole file).

const USER = { user_id: 1, email: 'planner@example.test', first_name_th: 'ทดสอบ', last_name_th: 'ระบบ', first_name_en: 'Test', last_name_en: 'User', department_id: 1, position_id: 1 }
const YEARS = { years: [2024, 2025].map((year, i) => ({ year, analysis_id: i + 8, population_year: year })), default_year: 2025 }

function stubApi(signedIn: boolean, expireOn?: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
      const unauthorized = () => json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
      if (url.startsWith('/api/auth/me')) return signedIn ? json(200, { user: USER }) : unauthorized()
      if (!signedIn || (expireOn && url.startsWith(expireOn))) return unauthorized()
      if (url.startsWith('/api/years')) return json(200, YEARS)
      if (url.startsWith('/api/results')) return json(200, { year: 2025, level: 'bangkok', rows: [] })
      if (url.startsWith('/api/dss/priority')) return json(200, DSS_FIXTURE)
      if (url.startsWith('/api/dss/alerts')) return json(200, ALERTS_FIXTURE)
      return json(200, [])
    }),
  )
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{`${location.pathname}|${(location.state as { from?: string } | null)?.from ?? ''}`}</div>
}

function renderAt(path: string, language: 'en' | 'th' = 'en') {
  window.localStorage.setItem('go-space:language', language)
  return render(
    <LanguageProvider>
      <AreaProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <AppRoutes />
            <LocationProbe />
          </MemoryRouter>
        </AuthProvider>
      </AreaProvider>
    </LanguageProvider>,
  )
}

const location = () => screen.getByTestId('location').textContent

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('a session that ends', () => {
  it('a 401 while loading the app data sends the user to /login with the return path and the message (EN)', async () => {
    stubApi(true, '/api/years')
    renderAt('/comparison')
    await vi.waitFor(() => expect(location()).toBe('/login|/comparison'))
    expect(screen.getByText('Your session has expired, please sign in again.')).toBeTruthy()
  })

  it('a 401 from a page’s own request does the same (TH)', async () => {
    stubApi(true, '/api/dss/priority')
    renderAt('/dss', 'th')
    await vi.waitFor(() => expect(location()).toBe('/login|/dss'))
    expect(screen.getByText('เซสชันหมดอายุแล้ว กรุณาเข้าสู่ระบบอีกครั้ง')).toBeTruthy()
  })

  it('keeps the query string in the return path', async () => {
    stubApi(true, '/api/dss/alerts')
    renderAt('/dss?tab=alerts')
    await vi.waitFor(() => expect(location()).toBe('/login|/dss?tab=alerts'))
  })

  it('a first visit while signed out shows the sign-in form without the message, makes no data request, and stays there (no loop)', async () => {
    stubApi(false)
    renderAt('/dashboard')
    await vi.waitFor(() => expect(location()).toBe('/login|/dashboard'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(location()).toBe('/login|/dashboard')
    expect(screen.getByRole('heading', { level: 2 })).toBeTruthy()
    expect(document.querySelector('[data-session-expired]')).toBeNull()
    const calls = (fetch as unknown as { mock: { calls: [string][] } }).mock.calls.map(([url]) => url)
    expect(calls.filter((url) => !url.startsWith('/api/auth/'))).toEqual([])
  })
})
