// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { GapLegend } from './GapLegend'
import { formatP75, gapClassLabel } from './dssText'
import { GAP_CLASS_COLORS, GAP_CLASSES } from '../../config/gapStyle'
import { accessibilityScale } from '../../config/mapStyle'
import { LanguageProvider } from '../../i18n/LanguageProvider'
import { en, th } from '../../i18n/strings'
import type { Strings } from '../../i18n/strings'
import { GAP_FIXTURE } from '../../data/dssGapFixture.test-data'

function renderLegend(language: 'en' | 'th') {
  window.localStorage.setItem('go-space:language', language)
  return render(
    <LanguageProvider>
      <GapLegend data={GAP_FIXTURE} />
    </LanguageProvider>,
  )
}

const classRows = () => [...document.querySelectorAll('[data-gap-class]')].map((li) => li.textContent)

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanup())

describe('gap grid classes', () => {
  it('labels the five classes, the first as "up to 600 m" (EN + TH)', () => {
    expect(GAP_CLASSES.map((c) => gapClassLabel(c, en))).toEqual(['Up to 600 m', '600–800 m', '800–1,200 m', '1,200–2,000 m', 'More than 2,000 m'])
    expect(GAP_CLASSES.map((c) => gapClassLabel(c, { ...en, dss: { ...en.dss, ...th.dss } } as Strings))).toEqual([
      'ไม่เกิน 600 ม.', '600–800 ม.', '800–1,200 ม.', '1,200–2,000 ม.', 'มากกว่า 2,000 ม.',
    ])
  })

  it('uses five distinct colors, none shared with the accessibility scale', () => {
    const colors = GAP_CLASSES.map((c) => GAP_CLASS_COLORS[c].toUpperCase())
    expect(new Set(colors).size).toBe(5)
    for (const band of accessibilityScale) expect(colors).not.toContain(band.color.toUpperCase())
  })

  it('formats the P75 threshold with one decimal', () => {
    expect(formatP75(31.3412)).toBe('31.3')
    expect(formatP75(29)).toBe('29.0')
  })
})

describe('GapLegend', () => {
  it('shows people per class, the critical rule with the year P75, and the totals (EN)', () => {
    renderLegend('en')
    expect(document.querySelector('[data-gap-total]')!.textContent).toBe('83,923')
    expect(classRows()).toEqual([
      'Up to 600 m1,718 people',
      '600–800 m7,659 people',
      '800–1,200 m22,711 people',
      '1,200–2,000 m35,823 people',
      'More than 2,000 m16,011 people',
    ])
    expect(document.querySelector('[data-gap-critical]')!.textContent).toBe(
      'Critical cellsMore than 1,200 m and at least 31.3 people per cell (P75, 2025)700 cells · 29,000 people',
    )
  })

  it('renders in Thai with the Buddhist-era year', () => {
    renderLegend('th')
    expect(classRows()[0]).toBe('ไม่เกิน 600 ม.1,718 คน')
    expect(document.querySelector('[data-gap-critical]')!.textContent).toBe(
      'ช่องวิกฤตไกลกว่า 1,200 ม. และมีประชากรตั้งแต่ 31.3 คนต่อช่อง (P75 ปี 2568)700 ช่อง · 29,000 คน',
    )
  })
})
