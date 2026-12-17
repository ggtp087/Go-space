// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, within } from '@testing-library/react'
import { CompareKpiGrid, type CompareItem } from './CompareKpiGrid'
import { en } from '../../i18n/strings'
import type { AreaRow } from '../../data/results'

function row(id: string, overrides: Partial<AreaRow> = {}): AreaRow {
  return {
    id,
    name: id,
    level: 'district',
    parentId: null,
    year: 2025,
    total_area_sqm: 1571945512.75,
    ops_area_sqm: 12448355.63821489,
    share_ops_pct: 0.7919075780455921,
    total_population: 5319579.999832,
    population_with_access: 1668233.2458928968,
    access_pct: 31.36024358963644,
    ops_count: { public_park: 45, park_15min: 519, sports_ground: 840, open_space: 31 },
    ...overrides,
  }
}

const colors = ['#2563EB', '#CA8A04', '#0D9488', '#DB2777', '#7C3AED']

function items(n: number): CompareItem[] {
  return Array.from({ length: n }, (_, i) => ({
    key: `a${i}`,
    title: i === 0 ? 'Bangkok' : `Area ${i}`,
    subtitle: '2025',
    color: colors[i],
    row: i === 0 ? row('bangkok') : row(`a${i}`, { total_area_sqm: 5_000_000 * i, ops_area_sqm: 50_000 * i, share_ops_pct: 1 * i, ops_count: { public_park: i, park_15min: 0, sports_ground: 0, open_space: 0 } }),
  }))
}

afterEach(() => cleanup())

describe('CompareKpiGrid', () => {
  it('lists the eight Dashboard metrics as rows, grouped under the two equations', () => {
    const { container } = render(<CompareKpiGrid items={items(2)} t={en} language="en" />)
    const groups = [...container.querySelectorAll('th[scope="colgroup"]')].map((th) => th.textContent)
    expect(groups).toEqual(['Eq. 2.1 - Area', 'Eq. 2.4 - Population'])
    const metrics = [...container.querySelectorAll('th[scope="row"]')].map((th) => th.textContent)
    expect(metrics).toEqual([
      'Total area',
      'OPS area',
      'Share of OPS',
      'Number of OPS',
      'Total population',
      'Population with access',
      'Population without access',
      'Access %',
    ])
  })

  it('shows one column per area, in the order added, with the Dashboard values for Bangkok', () => {
    const { container } = render(<CompareKpiGrid items={items(5)} t={en} language="en" />)
    const headers = [...container.querySelectorAll('th[scope="col"]')].slice(1).map((th) => th.textContent)
    expect(headers).toEqual(['Bangkok2025', 'Area 12025', 'Area 22025', 'Area 32025', 'Area 42025'])
    const bangkokColumn = [...container.querySelectorAll('tr')]
      .filter((tr) => tr.querySelector('th[scope="row"]'))
      .map((tr) => tr.querySelectorAll('td')[0].textContent)
    expect(bangkokColumn).toEqual(['1,571.95 km²', '12.45 km²', '0.79%', '1,435', '5,319,580', '1,668,233', '3,651,347', '31.4%'])
  })

  it('formats each area with the same rules (m² below 0.01 km²)', () => {
    const { container } = render(<CompareKpiGrid items={items(2)} t={en} language="en" />)
    const opsAreaRow = [...container.querySelectorAll('tr')].find((tr) => tr.querySelector('th[scope="row"]')?.textContent === 'OPS area')!
    expect(within(opsAreaRow).getAllByRole('cell').map((td) => td.textContent)).toEqual(['12.45 km²', '0.05 km²'])
  })

  it('shows a dash for an area without a result', () => {
    const list = items(2)
    list[1] = { ...list[1], row: undefined }
    const { container } = render(<CompareKpiGrid items={list} t={en} language="en" />)
    const accessRow = [...container.querySelectorAll('tr')].find((tr) => tr.querySelector('th[scope="row"]')?.textContent === 'Access %')!
    expect(within(accessRow).getAllByRole('cell').map((td) => td.textContent)).toEqual(['31.4%', '—'])
  })
})

describe('CompareKpiGrid bars', () => {
  function barsByMetric(container: HTMLElement): Record<string, string[]> {
    return Object.fromEntries(
      [...container.querySelectorAll('tr')]
        .filter((tr) => tr.querySelector('th[scope="row"]'))
        .map((tr) => [
          tr.querySelector('th')!.textContent!,
          [...tr.querySelectorAll<HTMLElement>('[data-bar] > span')].map((bar) => bar.style.width),
        ]),
    )
  }

  it('draws bars only on the two percentage rows', () => {
    const { container } = render(<CompareKpiGrid items={items(3)} t={en} language="en" />)
    const bars = barsByMetric(container)
    for (const metric of ['Total area', 'OPS area', 'Number of OPS', 'Total population', 'Population with access', 'Population without access']) {
      expect(bars[metric]).toEqual([])
    }
    expect(bars['Share of OPS']).toHaveLength(3)
    expect(bars['Access %']).toHaveLength(3)
  })

  it('scales share of OPS to the row maximum and access % to 100%', () => {
    // Shares 0.79 / 1 / 2 → the largest (2%) is full width; access 31.36% of 100%.
    const { container } = render(<CompareKpiGrid items={items(3)} t={en} language="en" />)
    const bars = barsByMetric(container)
    expect(bars['Share of OPS'][2]).toBe('100%')
    expect(parseFloat(bars['Share of OPS'][1])).toBeCloseTo(50, 5)
    expect(parseFloat(bars['Access %'][0])).toBeCloseTo(31.36, 1)
  })
})
