/**
 * The analysis years the app serves — the single place the range is defined.
 * The web never hard-codes it: it reads the years from GET /api/years.
 * Rows for later years (e.g. 2026, no population data) stay in the database
 * but are never returned, and requesting one is a 400.
 */
export const MIN_YEAR = 2017
export const MAX_YEAR = 2025
/** The year the UI opens on. */
export const DEFAULT_YEAR = MAX_YEAR

export function isYearInRange(year: number): boolean {
  return Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR
}
