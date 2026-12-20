import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { passwordChangedStamp, SESSION_COOKIE } from '../src/auth.js'
import { appPool, pool } from '../src/db.js'
import { LOW_ACCESS_BELOW_PCT, priorityLabel } from '../src/dss.js'

// Read-only: no account is created. The session cookie is signed here for an
// existing user (same claims as startSession), so nothing is written.

const app = createApp()
let cookie = ''

beforeAll(async () => {
  const { rows } = await appPool.query<{ user_id: number }>('select user_id from app.users order by user_id limit 1')
  if (!rows[0]) throw new Error('These tests need one existing user in app.users')
  const pwc = await passwordChangedStamp(appPool, rows[0].user_id)
  const token = jwt.sign({ sub: String(rows[0].user_id), pwc }, process.env.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '5m' })
  cookie = `${SESSION_COOKIE}=${token}`
})

afterAll(async () => {
  await pool.end()
})

describe('priorityLabel', () => {
  const median = 0.29
  it('labels low access + low share as few_ops', () => {
    expect(priorityLabel(11.1, 0.06, median)).toBe('few_ops')
  })
  it('labels low access with share at or above the median as hard_to_reach', () => {
    expect(priorityLabel(19.3, 0.43, median)).toBe('hard_to_reach')
    expect(priorityLabel(32, median, median)).toBe('hard_to_reach') // exactly at the median is not low
  })
  it('gives no label at access 40% or more', () => {
    expect(LOW_ACCESS_BELOW_PCT).toBe(40)
    expect(priorityLabel(40, 0.01, median)).toBeNull() // exactly 40 is not low
    expect(priorityLabel(39.999, 0.01, median)).toBe('few_ops')
    expect(priorityLabel(97.2, 5, median)).toBeNull()
  })
})

describe('GET /api/dss/priority', () => {
  it('requires a signed-in session', async () => {
    const res = await request(app).get('/api/dss/priority?year=2025')
    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHENTICATED')
    const forged = await request(app).get('/api/dss/priority?year=2025').set('Cookie', `${SESSION_COOKIE}=not-a-token`)
    expect(forged.status).toBe(401)
  })

  it.each([
    ['year=2016', 'year must be between'],
    ['year=2026', 'year must be between'],
    ['year=abc', 'year must be a positive integer'],
    ['year=2025&year=2024', 'year must be given once'],
    ['year=2025&district=10', 'district'],
    ['year=2025&district=100101', 'district must be a 4-digit district code'],
    ['year=2025&district=bangkok', 'district must be a 4-digit district code'],
  ])('rejects %s with 400', async (qs, message) => {
    const res = await request(app).get(`/api/dss/priority?${qs}`).set('Cookie', cookie)
    expect(res.status).toBe(400)
    expect(res.body.error).toContain(message)
  })

  it('returns 404 for an unknown district', async () => {
    const res = await request(app).get('/api/dss/priority?year=2025&district=1099').set('Cookie', cookie)
    expect(res.status).toBe(404)
  })

  it('matches the 2025 data check: ranks, median, labels', async () => {
    const res = await request(app).get('/api/dss/priority?year=2025').set('Cookie', cookie)
    expect(res.status).toBe(200)
    const body = res.body
    expect(body.rows).toHaveLength(180)
    expect(body.criteria.low_access_below_pct).toBe(40)
    expect(body.criteria.median_share_ops_pct).toBeCloseTo(0.28992, 4)
    expect(body.rows.slice(0, 3).map((r: { subdistrict_name_en: string; people_without_access: number }) => [r.subdistrict_name_en, Math.round(r.people_without_access)])).toEqual([
      ['Samae Dam', 124381],
      ['Bang Chan', 91281],
      ['Tha Raeng', 83923],
    ])
    expect(body.rows[0]).toMatchObject({ rank: 1, rank_by_access_pct: 15, label: 'few_ops', district_name_en: 'Bang Khun Thian' })
    expect(body.labels.few_ops.subdistricts).toBe(64)
    expect(body.labels.hard_to_reach.subdistricts).toBe(37)
    expect(body.labels.none.subdistricts).toBe(79)
    expect(Math.round(body.labels.few_ops.people_without_access)).toBe(1868218)
    expect(Math.round(body.bangkok.people_without_access)).toBe(3651347)
    expect(body.bangkok.access_pct).toBeCloseTo(31.36, 2)
    // every row's label follows the rule with the year's median
    for (const row of body.rows) expect(row.label).toBe(priorityLabel(row.access_pct, row.share_ops_pct, body.criteria.median_share_ops_pct))
  })

  it('defaults to the latest year and narrows rows by district, keeping Bangkok ranks and summary', async () => {
    const all = await request(app).get('/api/dss/priority').set('Cookie', cookie)
    expect(all.body.year).toBe(2025)
    const samaeDam = all.body.rows[0]
    const res = await request(app).get(`/api/dss/priority?year=2025&district=${samaeDam.district_code}`).set('Cookie', cookie)
    expect(res.status).toBe(200)
    expect(res.body.rows.every((r: { district_code: string }) => r.district_code === samaeDam.district_code)).toBe(true)
    expect(res.body.rows[0]).toMatchObject({ subdistrict_code: samaeDam.subdistrict_code, rank: 1 })
    expect(res.body.labels).toEqual(all.body.labels)
  })
})
