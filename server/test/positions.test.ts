import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { appPool, pool } from '../src/db.js'
import { signedSessionCookie, STRONG_PASSWORD, testEmail } from './helpers.js'

// The positions list (migration 007, report 4.6 / Appendix D): app.positions
// has its original columns only and exactly four rows, listed in a fixed
// order by name (Other last), never by position_id. Every request here is
// read-only or rejected by validation, so no account is created and nothing
// is written.

const app = createApp()
let cookie = ''

type Position = { position_id: number; name_en: string; name_th: string }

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

/** An id no position has. */
async function missingPositionId(): Promise<number> {
  const { rows } = await appPool.query<{ id: number }>('select coalesce(max(position_id), 0)::int + 1000 id from app.positions')
  return rows[0].id
}

describe('GET /api/positions', () => {
  it('lists exactly the four positions in dropdown order (EN + TH), Other last', async () => {
    const rows = await positions()
    expect(rows.map((r) => [r.name_en, r.name_th])).toEqual([
      ['Urban Planner', 'นักผังเมือง'],
      ['Urban Planning Analyst', 'นักวิเคราะห์ผังเมือง'],
      ['Spatial Data Analyst', 'นักวิเคราะห์ข้อมูลพื้นที่'],
      ['Other', 'อื่น ๆ'],
    ])
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(['name_en', 'name_th', 'position_id'])
  })

  it('does not depend on position_id order (Other has a lower id than two rows above it)', async () => {
    const rows = await positions()
    const ids = rows.map((r) => r.position_id)
    expect(ids).not.toEqual([...ids].sort((a, b) => a - b))
    expect(rows.at(-1)?.name_en).toBe('Other')
  })
})

describe('app.positions (report schema)', () => {
  it('has the original columns only and exactly four rows', async () => {
    const cols = await appPool.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'app' and table_name = 'positions' order by ordinal_position",
    )
    expect(cols.rows.map((r) => r.column_name)).toEqual(['position_id', 'name_en', 'name_th'])
    const { rows } = await appPool.query<{ n: number }>('select count(*)::int n from app.positions')
    expect(rows[0].n).toBe(4)
  })

  it('every profile references an existing position', async () => {
    const { rows } = await appPool.query<{ n: number }>(
      'select count(*)::int n from app.user_profiles u where not exists (select 1 from app.positions p where p.position_id = u.position_id)',
    )
    expect(rows[0].n).toBe(0)
  })
})

describe('choosing a position that does not exist', () => {
  it('register refuses it (and writes nothing)', async () => {
    const [department] = (await request(app).get('/api/departments')).body as { department_id: number }[]
    const email = testEmail('missing-position')
    const res = await request(app).post('/api/auth/register').send({
      email,
      password: STRONG_PASSWORD,
      first_name_th: 'ทดสอบ',
      last_name_th: 'ระบบ',
      first_name_en: 'Test',
      last_name_en: 'User',
      department_id: department.department_id,
      position_id: await missingPositionId(),
    })
    expect(res.status).toBe(400)
    expect(res.body.fields).toEqual({ position_id: 'invalid' })
    expect((await appPool.query('select 1 from app.users where email = $1', [email])).rows).toHaveLength(0)
  })

  it('the profile update refuses it; the account is unchanged', async () => {
    const me = await request(app).get('/api/auth/me').set('Cookie', cookie)
    expect(me.status).toBe(200)
    const user = me.body.user as { department_id: number; first_name_th: string; last_name_th: string; first_name_en: string; last_name_en: string }
    const res = await request(app)
      .patch('/api/account/profile')
      .set('Cookie', cookie)
      .send({
        first_name_th: user.first_name_th,
        last_name_th: user.last_name_th,
        first_name_en: user.first_name_en,
        last_name_en: user.last_name_en,
        department_id: user.department_id,
        position_id: await missingPositionId(),
      })
    expect(res.status).toBe(400)
    expect(res.body.fields).toEqual({ position_id: 'invalid' })
    expect((await request(app).get('/api/auth/me').set('Cookie', cookie)).body.user).toEqual(me.body.user)
  })
})
