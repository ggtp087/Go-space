import type { Language } from './LanguageContext'

const SQM_UNIT: Record<Language, string> = { en: 'm²', th: 'ตร.ม.' }
const SQKM_UNIT: Record<Language, string> = { en: 'km²', th: 'ตร.กม.' }

export function sqmToSqKm(sqm: number): number {
  return sqm / 1_000_000
}

/** A single OPS site's own area — m², rounded, thousands-grouped (e.g. a park's footprint). */
export function formatAreaSqm(sqm: number, language: Language): string {
  return `${Math.round(sqm).toLocaleString()} ${SQM_UNIT[language]}`
}

/** An aggregated or derived area (a sub-district/district/city total, or a service area) — km², 2 decimals (or as given), thousands-grouped. */
export function formatAreaSqKm(sqm: number, language: Language, decimals = 2): string {
  return `${sqmToSqKm(sqm).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${SQKM_UNIT[language]}`
}

/**
 * A total or derived area as km² (2 decimals), falling back to m² when it
 * would show as less than 0.01 km² — so a small OPS area never reads "0.00 km²".
 */
export function formatAreaAuto(sqm: number, language: Language): string {
  return Math.abs(sqmToSqKm(sqm)) < 0.01 ? formatAreaSqm(sqm, language) : formatAreaSqKm(sqm, language)
}
