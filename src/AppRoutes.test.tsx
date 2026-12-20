// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AppRoutes } from './AppRoutes'
import { LanguageProvider } from './i18n/LanguageProvider'
import { AreaProvider } from './state/AreaProvider'
import { AuthProvider } from './state/AuthProvider'
import type { ApiUser } from './data/api/client'

const USER: ApiUser = {
  user_id: 1,
  email: 'planner@example.test',
  first_name_th: 'ทดสอบ',
  last_name_th: 'ระบบ',
  first_name_en: 'Test',
  last_name_en: 'User',
  department_id: 1,
  position_id: 1,
}

/** The API as seen by the app: /auth/me answers signed in or 401; lookups answer empty lists. */
function stubApi(signedIn: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
      if (url.startsWith('/api/auth/me')) return signedIn ? json(200, { user: USER }) : json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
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

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('top navigation', () => {
  it('shows the five main sections in order (EN)', async () => {
    stubApi(true)
    renderAt('/dss')
    const nav = await screen.findByRole('navigation')
    const links = within(nav).getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual(['Map', 'Dashboard', 'Comparison', 'Decision Support', 'Reports'])
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/map', '/dashboard', '/comparison', '/dss', '/reports'])
  })

  it('shows the five main sections in order (TH), with the current one active', async () => {
    stubApi(true)
    renderAt('/reports', 'th')
    const nav = await screen.findByRole('navigation')
    const links = within(nav).getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual(['แผนที่', 'แดชบอร์ด', 'เปรียบเทียบ', 'ระบบช่วยตัดสินใจ', 'สร้างรายงาน'])
    expect(links.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent)).toEqual(['สร้างรายงาน'])
  })
})

describe.each([
  ['/dss', 'Decision Support', 'Find which sub-districts need action first and why', 'ระบบช่วยตัดสินใจ', 'ดูว่าแขวงใดควรแก้ไขก่อน และเพราะอะไร'],
  ['/reports', 'Reports', 'Create a PDF summary of a sub-district, district or Bangkok for a selected year', 'สร้างรายงาน', 'สร้างสรุปผลเป็น PDF ของแขวง เขต หรือกรุงเทพฯ ตามปีที่เลือก'],
])('%s', (path, titleEn, descriptionEn, titleTh, descriptionTh) => {
  it('redirects to /login with the return path when signed out', async () => {
    stubApi(false)
    renderAt(path)
    expect(await screen.findByTestId('location', {}, { timeout: 2000 })).toBeTruthy()
    await vi.waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/login|${path}`))
    expect(screen.queryByRole('heading', { level: 1, name: titleEn })).toBeNull()
  })

  it('renders the page shell with the in-development state when signed in (EN)', async () => {
    stubApi(true)
    renderAt(path)
    expect(await screen.findByRole('heading', { level: 1, name: titleEn })).toBeTruthy()
    expect(screen.getByText(descriptionEn)).toBeTruthy()
    expect(within(screen.getByRole('status')).getByText('In development')).toBeTruthy()
  })

  it('renders the page shell in Thai', async () => {
    stubApi(true)
    renderAt(path, 'th')
    expect(await screen.findByRole('heading', { level: 1, name: titleTh })).toBeTruthy()
    expect(screen.getByText(descriptionTh)).toBeTruthy()
    expect(within(screen.getByRole('status')).getByText('อยู่ระหว่างพัฒนา')).toBeTruthy()
  })
})
