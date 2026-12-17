// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, within } from '@testing-library/react'
import { AREA_COLUMN_MAX_PX, AREA_COLUMN_MIN_PX, CompareKpiGrid, LABEL_COLUMN_PX, type CompareItem } from './CompareKpiGrid'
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
    levelText: i === 0 ? 'Whole city' : `Sub-district · District ${i}`,
    color: colors[i],
    row: i === 0 ? row('bangkok') : row(`a${i}`, { total_area_sqm: 5_000_000 * i, ops_area_sqm: 50_000 * i, share_ops_pct: 1 * i, ops_count: { public_park: i, park_15min: 0, sports_ground: 0, open_space: 0 } }),
  }))
}

function metricRows(container: HTMLElement): HTMLTableRowElement[] {
  return [...container.querySelectorAll('tr')].filter((tr) => tr.querySelector('th[scope="row"]'))
}

function rowOf(container: HTMLElement, metric: string): HTMLTableRowElement {
  const found = metricRows(container).find((tr) => tr.querySelector('th[scope="row"]')?.textContent === metric)
  if (!found) throw new Error(`no row ${metric}`)
  return found
}

afterEach(() => cleanup())

describe('CompareKpiGrid', () => {
  it('lists the eight Dashboard metrics as rows, grouped under the two equations', () => {
    const { container } = render(<CompareKpiGrid items={items(2)} t={en} language="en" />)
    const groups = [...container.querySelectorAll('th[scope="colgroup"]')].map((th) => th.textContent)
    expect(groups).toEqual(['Eq. 2.1 - Area', 'Eq. 2.4 - Population'])
    expect(metricRows(container).map((tr) => tr.querySelector('th')!.textContent)).toEqual([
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

  it('shows each area with its level under the name, in the order added, and no year by default', () => {
    const { container } = render(<CompareKpiGrid items={items(3)} t={en} language="en" />)
    const headers = [...container.querySelectorAll('th[scope="col"]')].slice(1).map((th) => th.textContent)
    expect(headers).toEqual(['BangkokWhole city', 'Area 1Sub-district · District 1', 'Area 2Sub-district · District 2'])
  })

  it('shows the year under each area when given (compare years)', () => {
    const list = items(2).map((item, i) => ({ ...item, yearText: String(2018 + i * 7) }))
    const { container } = render(<CompareKpiGrid items={list} t={en} language="en" />)
    const headers = [...container.querySelectorAll('th[scope="col"]')].slice(1).map((th) => th.textContent)
    expect(headers).toEqual(['BangkokWhole city2018', 'Area 1Sub-district · District 12025'])
  })

  it('fills the card: a 220 px label column, area columns sharing the rest within 140–260 px, centered at the max', () => {
    const { container } = render(<CompareKpiGrid items={items(5)} t={en} language="en" />)
    const block = container.querySelector<HTMLElement>('[data-grid-block]')!
    expect(block.className).toContain('mx-auto')
    expect(block.style.minWidth).toBe(`${LABEL_COLUMN_PX + 5 * AREA_COLUMN_MIN_PX}px`)
    expect(block.style.maxWidth).toBe(`${LABEL_COLUMN_PX + 5 * AREA_COLUMN_MAX_PX}px`)
    expect(container.querySelector('table')!.className).toContain('w-full')
    const cols = [...container.querySelectorAll('col')].map((col) => col.style.width)
    expect(cols).toEqual([`${LABEL_COLUMN_PX}px`, '', '', '', '', ''])
    expect([LABEL_COLUMN_PX, AREA_COLUMN_MIN_PX, AREA_COLUMN_MAX_PX]).toEqual([220, 140, 260])
    // 5 areas fit without horizontal scroll in the 1280 px layout's card.
    expect(LABEL_COLUMN_PX + 5 * AREA_COLUMN_MIN_PX).toBeLessThanOrEqual(920)
  })

  it('shows the Dashboard values for Bangkok', () => {
    const { container } = render(<CompareKpiGrid items={items(5)} t={en} language="en" />)
    expect(metricRows(container).map((tr) => tr.querySelectorAll('td')[0].textContent)).toEqual([
      '1,571.95 km²',
      '12.448 km²',
      '0.79%',
      '1,435',
      '5,319,580',
      '1,668,233',
      '3,651,347',
      '31.4%',
    ])
  })

  it('shows OPS area in km² with 3 decimals for every area (no m², small areas not rounded to 0.01)', () => {
    const list = items(3)
    list[2] = { ...list[2], row: row('tiny', { ops_area_sqm: 13_000 }) }
    const { container } = render(<CompareKpiGrid items={list} t={en} language="en" />)
    expect(within(rowOf(container, 'OPS area')).getAllByRole('cell').map((td) => td.textContent)).toEqual(['12.448 km²', '0.050 km²', '0.013 km²'])
    // Total area stays at 2 decimals.
    expect(within(rowOf(container, 'Total area')).getAllByRole('cell').map((td) => td.textContent)).toEqual(['1,571.95 km²', '5.00 km²', '1,571.95 km²'])
  })

  it('uses the Thai unit for OPS area in Thai', () => {
    const { container } = render(<CompareKpiGrid items={items(2)} t={en} language="th" />)
    expect(within(rowOf(container, 'OPS area')).getAllByRole('cell').map((td) => td.textContent)).toEqual(['12.448 ตร.กม.', '0.050 ตร.กม.'])
  })

  it('shows a dash for an area without a result', () => {
    const list = items(2)
    list[1] = { ...list[1], row: undefined }
    const { container } = render(<CompareKpiGrid items={list} t={en} language="en" />)
    expect(within(rowOf(container, 'Access %')).getAllByRole('cell').map((td) => td.textContent)).toEqual(['31.4%', '—'])
  })
})

describe('CompareKpiGrid emphasis and bars', () => {
  const RESULTS = ['Share of OPS', 'Access %']
  const OTHERS = ['Total area', 'OPS area', 'Number of OPS', 'Total population', 'Population with access', 'Population without access']

  it('marks only the two equation results: tinted rows with bold values', () => {
    const { container } = render(<CompareKpiGrid items={items(3)} t={en} language="en" />)
    for (const metric of RESULTS) {
      const tr = rowOf(container, metric)
      expect(tr.dataset.result).toBe('true')
      expect(tr.className).toContain('bg-green-50')
      expect(tr.querySelector('td span')!.className).toContain('font-bold')
    }
    for (const metric of OTHERS) {
      const tr = rowOf(container, metric)
      expect(tr.dataset.result).toBeUndefined()
      expect(tr.className).not.toContain('bg-')
      expect(tr.querySelector('td span')!.className).toContain('font-normal')
    }
  })

  it('draws a bar only on Access % (none on Share of OPS or any other row)', () => {
    const { container } = render(<CompareKpiGrid items={items(3)} t={en} language="en" />)
    for (const metric of [...OTHERS, 'Share of OPS']) expect(rowOf(container, metric).querySelectorAll('[data-bar]')).toHaveLength(0)
    expect(rowOf(container, 'Access %').querySelectorAll('[data-bar]')).toHaveLength(3)
  })

  it('scales access % to a fixed 0–100%', () => {
    const { container } = render(<CompareKpiGrid items={items(3)} t={en} language="en" />)
    const widths = [...rowOf(container, 'Access %').querySelectorAll<HTMLElement>('[data-bar] > span')].map((bar) => parseFloat(bar.style.width))
    expect(widths[0]).toBeCloseTo(31.36, 1)
  })
})
