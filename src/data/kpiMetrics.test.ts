import { describe, expect, it } from 'vitest'
import { getEquationInputs } from './equationInputs'
import { formatKpiValue, KPI_GROUPS, type KpiId } from './kpiMetrics'
import type { RolledUpResult } from './results'

// Bangkok 2025 exactly as /api/results returns it (level=bangkok).
const bangkok2025: RolledUpResult = {
  total_area_sqm: 1571945512.75,
  ops_area_sqm: 12448355.63821489,
  share_ops_pct: 0.7919075780455921,
  total_population: 5319579.999832,
  population_with_access: 1668233.2458928968,
  access_pct: 31.36024358963644,
  ops_count: { public_park: 45, park_15min: 519, sports_ground: 840, open_space: 31 },
}

function all(row: RolledUpResult, language: 'en' | 'th' = 'en'): Record<KpiId, string> {
  const inputs = getEquationInputs(row)
  const ids = KPI_GROUPS.flatMap((g) => g.kpis)
  return Object.fromEntries(ids.map((id) => [id, formatKpiValue(inputs, id, language)])) as Record<KpiId, string>
}

describe('KPI_GROUPS', () => {
  it('has the Dashboard order: Eq. 2.1 area row, then Eq. 2.4 population row', () => {
    expect(KPI_GROUPS.map((g) => g.id)).toEqual(['area', 'population'])
    expect(KPI_GROUPS[0].kpis).toEqual(['totalArea', 'opsArea', 'opsShare', 'spaces'])
    expect(KPI_GROUPS[1].kpis).toEqual(['totalPopulation', 'covered', 'notCovered', 'accessibility'])
  })
})

describe('formatKpiValue', () => {
  it('formats Bangkok 2025 like the Dashboard tiles', () => {
    expect(all(bangkok2025)).toEqual({
      totalArea: '1,571.95 km²',
      opsArea: '12.45 km²',
      opsShare: '0.79%',
      spaces: '1,435',
      totalPopulation: '5,319,580',
      covered: '1,668,233',
      notCovered: '3,651,347',
      accessibility: '31.4%',
    })
  })

  it('uses Thai area units in Thai, everything else the same', () => {
    const th = all(bangkok2025, 'th')
    expect(th.totalArea).toBe('1,571.95 ตร.กม.')
    expect(th.opsArea).toBe('12.45 ตร.กม.')
    expect(th.spaces).toBe('1,435')
    expect(th.accessibility).toBe('31.4%')
  })

  it('switches to m² below 0.01 km², so a small OPS area never reads 0.00 km²', () => {
    const small = { ...bangkok2025, total_area_sqm: 812345.4, ops_area_sqm: 9876.4, share_ops_pct: 1.2158 }
    const f = all(small)
    expect(f.opsArea).toBe('9,876 m²')
    expect(f.totalArea).toBe('0.81 km²')
    expect(f.opsShare).toBe('1.22%')
  })

  it('keeps share at 2 decimals and access at 1, including trailing zeros', () => {
    const row = { ...bangkok2025, share_ops_pct: 2, access_pct: 50 }
    expect(all(row).opsShare).toBe('2.00%')
    expect(all(row).accessibility).toBe('50.0%')
  })

  it('shows people as whole persons that add up (with + without = total)', () => {
    const inputs = getEquationInputs(bangkok2025)
    expect(inputs.withAccess + inputs.withoutAccess).toBe(inputs.totalPopulation)
  })

  it('shows zero OPS as 0', () => {
    const none = { ...bangkok2025, ops_count: { public_park: 0, park_15min: 0, sports_ground: 0, open_space: 0 } }
    expect(all(none).spaces).toBe('0')
  })
})
