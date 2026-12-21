import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import type { Express } from 'express'
import { createApp } from '../src/app.js'
import { isPublicApiRoute, PUBLIC_API_ROUTES } from '../src/auth.js'
import { appPool, pool } from '../src/db.js'
import { signedSessionCookie } from './helpers.js'

// Default-deny: every route the app registers under /api needs a session,
// except PUBLIC_API_ROUTES. The routes are read from the app itself, so a
// route added later is checked too. Every request here is signed out or
// invalid, so nothing is written to the database.

type Layer = { route?: { path: string; methods: Record<string, boolean> }; handle?: { stack?: Layer[] } }

/** Every "METHOD /path" registered under /api (paths relative to /api). */
function registeredRoutes(app: Express): { method: string; path: string }[] {
  const out: { method: string; path: string }[] = []
  const walk = (stack: Layer[]) => {
    for (const layer of stack) {
      if (layer.route) for (const m of Object.keys(layer.route.methods)) out.push({ method: m.toUpperCase(), path: layer.route.path })
      else if (layer.handle?.stack) walk(layer.handle.stack)
    }
  }
  walk((app as unknown as { router: { stack: Layer[] } }).router.stack)
  return out
}

/** A concrete URL for a route path (fills route parameters). */
const concrete = (path: string) => `/api${path.replace(/:[a-z_]+/g, '1')}`

const app = createApp()
const routes = registeredRoutes(app)
let cookie = ''

beforeAll(async () => {
  cookie = await signedSessionCookie()
})

afterAll(async () => {
  await pool.end()
  await appPool.end()
})

function send(method: string, url: string) {
  const r = request(app)[method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete'](url)
  return method === 'GET' ? r : r.send({})
}

describe('every API route needs a session (default-deny)', () => {
  it('finds the registered routes', () => {
    expect(routes.length).toBeGreaterThanOrEqual(31)
    expect(routes).toContainEqual({ method: 'GET', path: '/results' })
    expect(routes).toContainEqual({ method: 'POST', path: '/reports/pdf' })
  })

  it('the allowlist names only registered routes', () => {
    const registered = new Set(routes.map((r) => `${r.method} ${r.path}`))
    for (const entry of PUBLIC_API_ROUTES) expect(registered.has(entry), entry).toBe(true)
  })

  it('answers 401 without a session for every route outside the allowlist', async () => {
    const locked = routes.filter((r) => !isPublicApiRoute(r.method, r.path))
    expect(locked.length).toBe(routes.length - PUBLIC_API_ROUTES.size)
    for (const r of locked) {
      const res = await send(r.method, concrete(r.path))
      expect({ route: `${r.method} ${r.path}`, status: res.status, code: res.body.code }).toEqual({ route: `${r.method} ${r.path}`, status: 401, code: 'UNAUTHENTICATED' })
    }
  })

  it('also with an invalid or tampered cookie, and for unknown paths', async () => {
    for (const bad of ['gospace_session=nope', `${cookie.slice(0, -4)}AAAA`]) {
      expect((await request(app).get('/api/results?year=2025&level=bangkok').set('Cookie', bad)).status).toBe(401)
    }
    expect((await request(app).get('/api/not-a-route')).status).toBe(401)
    expect((await request(app).get('/api/not-a-route').set('Cookie', cookie)).status).toBe(404)
  })

  it('the allowlisted routes answer without a session (their own answer, not the lock)', async () => {
    for (const entry of PUBLIC_API_ROUTES) {
      const [method, path] = entry.split(' ')
      const res = await send(method, concrete(path))
      // /auth/me answers 401 itself when signed out; every other public route is never the lock's 401.
      if (entry === 'GET /auth/me') expect(res.status).toBe(401)
      else expect({ entry, locked: res.status === 401 && res.body.code === 'UNAUTHENTICATED' }).toEqual({ entry, locked: false })
    }
  })

  it('the formerly open data routes work with a session', async () => {
    const bbox = '100.50,13.73,100.53,13.76'
    for (const url of [
      '/api/years',
      '/api/ops-types',
      '/api/results?year=2025&level=bangkok',
      '/api/results/series?area=bangkok',
      '/api/search?q=din',
      `/api/ops?year=2025&bbox=${bbox}`,
      '/api/ops/nearby?area=1026&year=2025',
      `/api/service-areas?year=2025&bbox=${bbox}`,
      `/api/roads?bbox=${bbox}&zoom=16`,
      `/api/population-grid?year=2025&bbox=${bbox}&zoom=16`,
      `/api/ops-polygons?year=2025&bbox=${bbox}&zoom=16`,
    ]) {
      const res = await request(app).get(url).set('Cookie', cookie)
      expect({ url, status: res.status }).toEqual({ url, status: 200 })
    }
  })
})
