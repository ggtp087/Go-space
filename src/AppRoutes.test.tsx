// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AppRoutes } from './AppRoutes'
import { LanguageProvider } from './i18n/LanguageProvider'
import { AreaProvider } from './state/AreaProvider'
import { AuthProvider } from './state/AuthProvider'
import type { ApiUser } from './data/api/client'
import { DSS_FIXTURE } from './data/dssFixture.test-data'
import { GAP_FIXTURE } from './data/dssGapFixture.test-data'
import { CITY_FIXTURE, SUBDISTRICT_FIXTURE } from './data/dssRecommendFixture.test-data'
import { TARGETS_BANGKOK_FIXTURE, TARGETS_SUBDISTRICT_FIXTURE } from './data/dssTargetsFixture.test-data'
import { ALERTS_FIXTURE, CHANGE_FIXTURE } from './data/dssChangeFixture.test-data'
import { DISTRICT_ALERTS_FIXTURE, DISTRICT_CHANGE_FIXTURE, DISTRICT_GAP_FIXTURE, DISTRICT_PRIORITY_FIXTURE, DISTRICT_RECS_FIXTURE, TARGETS_BANGKOK_DISTRICTS_FIXTURE, TARGETS_DISTRICT_FIXTURE } from './data/dssDistrictFixture.test-data'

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

const YEARS = { years: [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025].map((year, i) => ({ year, analysis_id: i + 1, population_year: year })), default_year: 2025 }

/**
 * The API as seen by the app: /auth/me answers signed in or 401; every data
 * route needs a session (401 otherwise, as on the server); lookups answer
 * empty lists. expireOn: a path prefix that answers 401 although the session
 * check passed (the session expired mid-visit).
 */
function stubApi(signedIn: boolean, expireOn?: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
      if (url.startsWith('/api/auth/me')) return signedIn ? json(200, { user: USER }) : json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
      if (!signedIn || (expireOn && url.startsWith(expireOn))) return json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
      if (url.startsWith('/api/years')) return json(200, YEARS)
      if (url.startsWith('/api/results')) return json(200, { year: 2025, level: 'bangkok', rows: [] })
      // District level (v0.25)
      if (url.startsWith('/api/dss/priority') && url.includes('level=district')) return json(200, DISTRICT_PRIORITY_FIXTURE)
      if (url.startsWith('/api/dss/gap-grid') && /[?&]district=/.test(url)) return json(200, DISTRICT_GAP_FIXTURE)
      if (url.startsWith('/api/dss/recommendations') && url.includes('scope=district')) return json(200, DISTRICT_RECS_FIXTURE)
      if (url.startsWith('/api/dss/change') && /[?&]district=/.test(url)) return json(200, DISTRICT_CHANGE_FIXTURE)
      if (url.startsWith('/api/dss/alerts') && url.includes('level=district')) return json(200, DISTRICT_ALERTS_FIXTURE)
      if (url.startsWith('/api/dss/targets') && /[?&]area=\d{4}(&|$)/.test(url)) return json(200, TARGETS_DISTRICT_FIXTURE)
      if (url.startsWith('/api/dss/targets') && url.includes('area=bangkok')) return json(200, TARGETS_BANGKOK_DISTRICTS_FIXTURE)
      if (url.startsWith('/api/dss/gap-grid')) return signedIn ? json(200, GAP_FIXTURE) : json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
      if (url.startsWith('/api/dss/alerts')) return signedIn ? json(200, ALERTS_FIXTURE) : json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
      if (url.startsWith('/api/dss/change')) return signedIn ? json(200, CHANGE_FIXTURE) : json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
      if (url.startsWith('/api/dss/targets'))
        return signedIn ? json(200, url.includes('area=bangkok') ? TARGETS_BANGKOK_FIXTURE : TARGETS_SUBDISTRICT_FIXTURE) : json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
      if (url.startsWith('/api/dss/recommendations'))
        return signedIn ? json(200, url.includes('scope=subdistrict') ? SUBDISTRICT_FIXTURE : CITY_FIXTURE) : json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
      if (url.startsWith('/api/dss/priority')) return signedIn ? json(200, DSS_FIXTURE) : json(401, { error: 'Not signed in', code: 'UNAUTHENTICATED' })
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

describe.each([['/dss'], ['/reports'], ['/reports/print?scope=bangkok&code=bangkok&year=2025&lang=en'], ['/dss/subdistrict/102401']])('%s when signed out', (path) => {
  it('redirects to /login with the return path', async () => {
    stubApi(false)
    renderAt(path)
    await vi.waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/login|${path}`))
    expect(screen.queryByRole('navigation')).toBeNull() // the app shell (navbar + page) is not rendered
  })
})

describe('/dss when signed in', () => {
  it('shows the Priority tab with the ranked table (EN)', async () => {
    stubApi(true)
    renderAt('/dss')
    expect(await screen.findByRole('heading', { level: 1, name: 'Decision Support' })).toBeTruthy()
    expect(screen.getByText('Find which sub-districts need action first and why')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Priority', pressed: true })).toBeTruthy()
    expect(await screen.findByRole('link', { name: 'Open Samae Dam' })).toBeTruthy()
  })

  it('renders in Thai', async () => {
    stubApi(true)
    renderAt('/dss', 'th')
    expect(await screen.findByRole('heading', { level: 1, name: 'ระบบช่วยตัดสินใจ' })).toBeTruthy()
    expect(screen.getByText('ดูว่าแขวงใดควรแก้ไขก่อน และเพราะอะไร')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'จัดลำดับ', pressed: true })).toBeTruthy()
    expect(await screen.findByRole('link', { name: 'เปิด แสมดำ' })).toBeTruthy()
  })

  it('opens the sub-district stub page with the same numbers', async () => {
    stubApi(true)
    renderAt('/dss/subdistrict/101001')
    expect(await screen.findByRole('heading', { level: 1, name: 'Min Buri' })).toBeTruthy()
    const text = document.querySelector('main')!.textContent
    for (const value of ['4 of 4', '41 of 4', '78,426', '97,200', '19.3%', '0.43%', 'OPS present, hard to reach']) expect(text).toContain(value)
    // DSS function 2: the gap grid section with its legend
    expect(await screen.findByRole('heading', { name: 'Walking distance to the nearest open public space' })).toBeTruthy()
    expect((await screen.findByText('Up to 600 m')).closest('[data-gap-class]')!.textContent).toBe('Up to 600 m1,718 people')
    // DSS function 3: the sub-district's recommended sites
    expect(await screen.findByRole('heading', { name: 'Recommended sites for new open public space' })).toBeTruthy()
    expect(document.querySelector('[data-rec-table="subdistrict"] [data-rank="1"] [data-rec-people]')!.textContent).toBe('+3,000 people')
    // DSS function 5: what changed since last year
    expect(await screen.findByRole('heading', { name: 'What changed since last year' })).toBeTruthy()
    // DSS function 4: the Targets card with the path
    expect(await screen.findByRole('heading', { name: 'Targets' })).toBeTruthy()
    expect((await screen.findByText('2 sites reach 46.0%; more sites are needed.')).hasAttribute('data-path-summary')).toBe(true)
  })

  it('opens the "Furthest from target" tab from the URL, with the target kept', async () => {
    stubApi(true)
    renderAt('/dss?tab=targets&target=40')
    expect(await screen.findByRole('button', { name: 'Furthest from target', pressed: true })).toBeTruthy()
    expect(((await screen.findByLabelText('Access target (%)')) as HTMLInputElement).value).toBe('40')
    expect(await screen.findByRole('heading', { name: 'Sub-districts by people still needed to reach the target' })).toBeTruthy()
  })

  it('opens the "Increase in people without access" tab from the URL', async () => {
    stubApi(true)
    renderAt('/dss?tab=alerts')
    expect(await screen.findByRole('button', { name: 'Increase in people without access', pressed: true })).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Sub-districts where people without access increased by 500 or more' })).toBeTruthy()
  })

  it('uses the default of 50% (adapted from Green Bangkok 2030) when the URL has no target', async () => {
    stubApi(true)
    renderAt('/dss?tab=targets')
    expect(((await screen.findByLabelText('Access target (%)')) as HTMLInputElement).value).toBe('50')
    const calls = (fetch as unknown as { mock: { calls: [string][] } }).mock.calls.map(([url]) => url).filter((url) => url.startsWith('/api/dss/targets'))
    expect(calls.every((url) => url.includes('target=50'))).toBe(true)
  })
})

describe('/dss at district level', () => {
  it('switches the Priority tab to the 50 districts from the URL (?level=district), EN + TH', async () => {
    stubApi(true)
    renderAt('/dss?level=district')
    expect(await screen.findByRole('heading', { level: 3, name: 'Districts by people without access' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'District' }).getAttribute('aria-pressed')).toBe('true')
    cleanup()
    renderAt('/dss?level=district', 'th')
    expect(await screen.findByRole('heading', { level: 3, name: 'เขตเรียงตามจำนวนประชากรที่เข้าไม่ถึง' })).toBeTruthy()
  })

  it('shows the district lists on the targets and alerts tabs; the top 20 sites tab has no level switch', async () => {
    stubApi(true)
    renderAt('/dss?tab=targets&level=district')
    expect(await screen.findByRole('heading', { level: 3, name: 'Districts by people still needed to reach the target' })).toBeTruthy()
    cleanup()
    renderAt('/dss?tab=alerts&level=district')
    expect(await screen.findByRole('heading', { level: 3, name: 'Districts where people without access increased by 1,000 or more' })).toBeTruthy()
    cleanup()
    renderAt('/dss?tab=sites&level=district')
    await screen.findByText('Analysis year 2025 (sites are computed for 2025 only)')
    expect(document.querySelector('[data-level-switch]')).toBeNull()
  })

  it('opens the district page with its label, change, sites, targets and sub-districts (EN + TH)', async () => {
    stubApi(true)
    renderAt('/dss/district/1046')
    expect(await screen.findByRole('heading', { level: 1, name: 'Khlong Sam Wa' })).toBeTruthy()
    expect(document.querySelector('[data-district-label] [data-label]')!.getAttribute('data-label')).toBe('few_ops')
    expect(document.querySelector('[data-subdistrict-labels]')!.getAttribute('data-subdistrict-labels')).toBe('4-1-0')
    expect(await screen.findByRole('heading', { level: 3, name: 'What changed since last year' })).toBeTruthy()
    const sites = await vi.waitFor(() => {
      const table = document.querySelector('[data-rec-table="district"]')
      if (!table) throw new Error('no sites yet')
      return table
    })
    expect(sites.querySelectorAll('tbody tr')).toHaveLength(2)
    expect(sites.textContent).toContain('+4,334 people')
    expect(await screen.findByText(/2 sites reach 28\.5%; more sites are needed\./)).toBeTruthy()
    // Its sub-districts, each linking to its page (Bang Chan is in Khlong Sam Wa).
    expect(document.querySelector('[data-district-subdistricts] a')!.getAttribute('href')).toBe('/dss/subdistrict/104601')
    cleanup()
    renderAt('/dss/district/1046', 'th')
    expect(await screen.findByRole('heading', { level: 3, name: 'แขวงในเขตคลองสามวา' })).toBeTruthy()
  })

  it("links a sub-district's page to its district's page", async () => {
    stubApi(true)
    renderAt('/dss/subdistrict/104601')
    expect((await screen.findByText('Open Khlong Sam Wa district')).getAttribute('href')).toBe('/dss/district/1046')
  })
})

describe('the definition of people without access (v1.0-rc4)', () => {
  const EN_DEF = 'People without access = residents living farther than a 400 m walk from any open public space (total population minus population with access).'
  const TH_DEF = 'คนที่เข้าไม่ถึง = ประชากรที่อยู่ไกลเกินระยะเดิน 400 เมตรจากพื้นที่เปิดโล่งสาธารณะ (ประชากรทั้งหมด ลบ ประชากรที่เข้าถึง)'
  const definitions = () => [...document.querySelectorAll('[data-definition="people-without-access"]')].map((p) => p.textContent)

  it.each([['/dss'], ['/dss?level=district'], ['/dss?tab=alerts'], ['/dss?tab=alerts&level=district'], ['/dss/subdistrict/104601'], ['/dss/district/1046']])(
    'shows it once where the term first appears: %s',
    async (path) => {
      stubApi(true)
      renderAt(path)
      await vi.waitFor(() => expect(definitions()).toEqual([EN_DEF]))
    },
  )

  it('in Thai', async () => {
    stubApi(true)
    renderAt('/dss/district/1046', 'th')
    await vi.waitFor(() => expect(definitions()).toEqual([TH_DEF]))
  })
})

describe('/reports when signed in', () => {
  it('shows the report form and the preview of the print page (EN + TH)', async () => {
    stubApi(true)
    renderAt('/reports')
    expect(await screen.findByRole('heading', { level: 1, name: 'Reports' })).toBeTruthy()
    expect(screen.getByText('Create a PDF summary of a sub-district, district or Bangkok for a selected year')).toBeTruthy()
    const form = screen.getByRole('form', { name: 'Create a report' })
    expect(within(form).getByLabelText('Report for')).toBeTruthy()
    expect((within(form).getByLabelText('Year') as HTMLSelectElement).value).toBe('2025')
    expect(within(form).getByRole('button', { name: 'Download PDF' })).toBeTruthy()
    // Nothing chosen elsewhere in the app: Bangkok, in the app's language.
    expect(screen.getByTitle('Preview of the report').getAttribute('src')).toBe('/reports/print?scope=bangkok&code=bangkok&year=2025&lang=en')
    cleanup()
    renderAt('/reports', 'th')
    expect(await screen.findByRole('heading', { level: 1, name: 'สร้างรายงาน' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'ดาวน์โหลด PDF' })).toBeTruthy()
    expect(screen.getByTitle('ตัวอย่างรายงาน').getAttribute('src')).toBe('/reports/print?scope=bangkok&code=bangkok&year=2025&lang=th')
  })
})
