import { describe, expect, it } from 'vitest'
import { formatCount, formatOptionCount, opsCountForType } from './opsCounts'

const counts = { open_space: 31, public_park: 45, park_15min: 519, sports_ground: 840 }
const zero = { open_space: 0, public_park: 0, park_15min: 0, sports_ground: 0 }

describe('opsCountForType', () => {
  it('sums every type for "all"', () => {
    expect(opsCountForType(counts, 'all')).toBe(1435)
  })
  it('returns a single type', () => {
    expect(opsCountForType(counts, 'public_park')).toBe(45)
    expect(opsCountForType(counts, 'sports_ground')).toBe(840)
  })
  it('is 0 for an area without OPS', () => {
    expect(opsCountForType(zero, 'all')).toBe(0)
    expect(opsCountForType(zero, 'open_space')).toBe(0)
  })
  it('adds up: the types sum to "all"', () => {
    const byType = (['open_space', 'public_park', 'park_15min', 'sports_ground'] as const).reduce((s, t) => s + opsCountForType(counts, t), 0)
    expect(byType).toBe(opsCountForType(counts, 'all'))
  })
})

describe('formatCount', () => {
  it('uses thousands separators', () => {
    expect(formatCount(1435)).toBe('1,435')
    expect(formatCount(1234567)).toBe('1,234,567')
  })
  it('keeps small numbers and 0 as they are', () => {
    expect(formatCount(12)).toBe('12')
    expect(formatCount(0)).toBe('0')
  })
})

describe('formatOptionCount', () => {
  const template = '{label} ({count})'
  it('puts the count in brackets after the label, with a space', () => {
    expect(formatOptionCount(template, 'Sathon', 1234)).toBe('Sathon (1,234)')
    expect(formatOptionCount(template, 'สาทร', 12)).toBe('สาทร (12)')
  })
  it('shows (0) for an empty area', () => {
    expect(formatOptionCount(template, 'All sub-districts', 0)).toBe('All sub-districts (0)')
  })
})
