import { opsTypeValues, type OpsType, type OpsTypeFilter } from '../config/opsTypes'

// OPS counts per area come from /api/results (ops_count per type): each OPS
// is counted once, in its primary_subdistrict_id, if opened_year <= the year;
// district and Bangkok counts are the server's sums of their sub-districts.
// The Dashboard KPI and the Map's area dropdowns both count with this one
// function, so their numbers always agree.

/** The number of OPS of one type, or of every type for 'all'. */
export function opsCountForType(counts: Record<OpsType, number>, type: OpsTypeFilter): number {
  if (type !== 'all') return counts[type]
  return opsTypeValues.reduce((sum, value) => sum + counts[value], 0)
}

/** Whole-number count with thousands separators — identical in EN and TH ("1,435"). */
export function formatCount(count: number): string {
  return count.toLocaleString('en-US', { maximumFractionDigits: 0 })
}

/**
 * A dropdown option label with its count, from a strings.ts template with
 * {label} and {count} — e.g. "{label} ({count})" → "Sathon (1,234)".
 */
export function formatOptionCount(template: string, label: string, count: number): string {
  return template.replaceAll('{label}', label).replaceAll('{count}', formatCount(count))
}
