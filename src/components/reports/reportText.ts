import type { Language } from '../../i18n/LanguageContext'
import type { Strings } from '../../i18n/strings'
import { formatYear } from '../../i18n/formatYear'
import type { ReportScope } from '../../data/reports'

/** "Sam Sen Nok sub-district, Huai Khwang district" / "แขวงสามเสนนอก เขตห้วยขวาง" / "Bangkok". */
export function reportAreaName(scope: ReportScope, name: string, districtName: string | null, t: Strings): string {
  if (scope === 'bangkok') return t.reports.areaBangkok
  if (scope === 'district') return t.reports.areaDistrict.replace('{name}', name)
  return t.reports.areaSubdistrict.replace('{name}', name).replace('{district}', districtName ?? '')
}

/** The generated date in Bangkok time: "21 December 2026" / "21 ธันวาคม 2569". */
export function formatGeneratedDate(date: Date, language: Language): string {
  return new Intl.DateTimeFormat(language === 'th' ? 'th-TH-u-ca-buddhist' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' }).format(date)
}

/** A CSS string literal (for @page margin-box content). */
export function cssString(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`
}

/**
 * The page's print rules: A4 portrait, and on every page a running header
 * (report area · year) and the footer (project credit + "Page n of N").
 * Written per report, because the margin boxes' text depends on the language.
 */
export function reportPageCss(areaName: string, year: number, language: Language, t: Strings): string {
  const header = `GO SPAce · ${areaName} · ${formatYear(year, language)}`
  const box = "font-family: 'IBM Plex Sans Thai', 'IBM Plex Sans', sans-serif; font-size: 7.5pt; color: #6B7280;"
  return `@page {
  size: A4 portrait;
  margin: 16mm 14mm 17mm 14mm;
  @top-left { content: ${cssString(header)}; ${box} }
  @bottom-left { content: ${cssString(t.brand.footLine1)}; ${box} }
  @bottom-right { content: ${cssString(`${t.reports.pageLabel} `)} counter(page) ${cssString(` ${t.reports.pageOf} `)} counter(pages); ${box} }
}`
}

/** "Its sub-districts: 2 Few OPS · 1 OPS present, hard to reach · 3 access 40% or more" (EN/TH). */
export function subdistrictLabelCountsText(counts: { few_ops: number; hard_to_reach: number; none: number }, t: Strings): string {
  return t.reports.subdistrictLabelsLine.replace('{few}', String(counts.few_ops)).replace('{hard}', String(counts.hard_to_reach)).replace('{none}', String(counts.none))
}
