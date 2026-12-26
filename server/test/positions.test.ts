import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { appPool, pool } from '../src/db.js'
import { signedSessionCookie, STRONG_PASSWORD, testEmail } from './helpers.js'

// The positions list (migration 006): the decided target users' three CPUD
// positions plus Other, in order; the old generic positions are kept (accounts
// may reference them) but hidden. Every request here is read-only or rejected
// by validation, so no account is created and nothing is written.

const app = createApp()
let cookie = ''

type Position = { position_id: number; name_en: string; name_th: string; active: boolean }

beforeAll(async () => {
  cookie = await signedSessionCookie()
})

afterAll(async () => {
  await pool.end()
  await appPool.end()
})

async function positions(): Promise<Position[]> {
  const res = await request(app).get('/api/positions')
  expect(res.status).toBe(200)
  return res.body as Position[]
}

describe('GET /api/positions', () => {
  it('lists the four active positions first, in dropdown order (EN + TH), then the hidden ones', async () => {
    const rows = await positions()
    const active = rows.filter((r) => r.active)
    expect(active.map((r) => [r.name_en, r.name_th])).toEqual([
      ['Urban Planner', 'นักผังเมือง'],
      ['Urban Planning Analyst', 'นักวิเคราะห์ผังเมือง'],
      ['Spatial Data Analyst', 'นักวิเคราะห์ข้อมูลพื้นที่'],
      ['Other', 'อื่น ๆ'],
    ])
    expect(rows.slice(0, 4)).toEqual(active)
    const hidden = rows.filter((r) => !r.active).map((r) => r.name_en)
    expect(hidden).toEqual(expect.arrayContaining(['Architect', 'Civil Engineer', 'Administrative Officer']))
    expect(hidden).toHaveLength(rows.length - 4)
  })

  it('keeps every position a profile references (none deleted)', async () => {
    const { rows } = await appPool.query<{ n: number }>(
      'select count(*)::int n from app.user_profiles u where not exists (select 1 from app.positions p where p.position_id = u.position_id)',
    )
    expect(rows[0].n).toBe(0)
  })
})

describe('choosing a hidden position', () => {
  it('register refuses a hidden position (and writes nothing)', async () => {
    const hidden = (await positions()).find((r) => !r.active)!
    const [department] = (await request(app).get('/api/departments')).body as { department_id: number }[]
    const email = testEmail('hidden-position')
    const res = await request(app).post('/api/auth/register').send({
      email,
      password: STRONG_PASSWORD,
      first_name_th: 'ทดสอบ',
      last_name_th: 'ระบบ',
      first_name_en: 'Test',
      last_name_en: 'User',
      department_id: department.department_id,
      position_id: hidden.position_id,
    })
    expect(res.status).toBe(400)
    expect(res.body.fields).toEqual({ position_id: 'invalid' })
    expect((await appPool.query('select 1 from app.users where email = $1', [email])).rows).toHaveLength(0)
  })

  it('the profile cannot switch to a hidden position it does not already have; the account still loads', async () => {
    const me = await request(app).get('/api/auth/me').set('Cookie', cookie)
    expect(me.status).toBe(200)
    const user = me.body.user as { position_id: number; department_id: number; first_name_th: string; last_name_th: string; first_name_en: string; last_name_en: string }
    const other = (await positions()).find((r) => !r.active && r.position_id !== user.position_id)!
    const res = await request(app)
      .patch('/api/account/profile')
      .set('Cookie', cookie)
      .send({
        first_name_th: user.first_name_th,
        last_name_th: user.last_name_th,
        first_name_en: user.first_name_en,
        last_name_en: user.last_name_en,
        department_id: user.department_id,
        position_id: other.position_id,
      })
    expect(res.status).toBe(400)
    expect(res.body.fields).toEqual({ position_id: 'invalid' })
    expect((await request(app).get('/api/auth/me').set('Cookie', cookie)).body.user).toEqual(me.body.user)
  })
})
