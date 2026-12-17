import { formatYear } from '../i18n/formatYear'
import type { Language } from '../i18n/LanguageContext'
import { getAvailableYears } from './api/store'

// The UI year is spatial.analysis.analysis_year. The list of years and the
// default year come from /api/years (data/api/store.ts), whose range is set
// on the server (server/src/yearRange.ts) — never hard-coded here.
export type Year = number

/**
 * Fills "{from}" / "{to}" in a string with the first and last year from
 * /api/years, CE in English and BE in Thai — e.g. "Trend, {from}–{to}" →
 * "Trend, 2017–2025" / "แนวโน้ม 2560–2568".
 */
export function fillYearRange(text: string, language: Language): string {
  const years = getAvailableYears()
  return text.replaceAll('{from}', formatYear(years[0], language)).replaceAll('{to}', formatYear(years[years.length - 1], language))
}
