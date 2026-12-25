import { GAP_CLASS_COLORS, GAP_CLASSES, GAP_CRITICAL_COLOR } from '../../config/gapStyle'
import type { GapClass, GapGridResponse } from '../../data/dssGap'
import { formatCount } from '../../data/opsCounts'
import { formatYear } from '../../i18n/formatYear'
import { useLanguage } from '../../i18n/LanguageContext'
import { gapClassLabel, formatP75 } from './dssText'

/** People per distance class, the critical cells (with the year's P75) and the map symbols (a sub-district's or a district's grid). */
export function GapLegend({ data, boundaryLabel }: { data: Pick<GapGridResponse, 'year' | 'classes' | 'people_outside' | 'threshold'>; boundaryLabel?: string }) {
  const { t, language } = useLanguage()
  const yearText = formatYear(data.year, language)
  const byClass = new Map(data.classes.map((c) => [c.class, c]))
  const critical = data.classes.reduce((sum, c) => ({ cells: sum.cells + c.critical_cells, people: sum.people + c.critical_population }), { cells: 0, people: 0 })
  return (
    <div className="text-[12.5px]" data-gap-legend>
      <p className="text-[12px] font-semibold text-slate">{t.dss.gapPeopleOutside}</p>
      <p className="mb-3 text-[20px] font-bold text-ink tabular-nums" data-gap-total>
        {formatCount(Math.round(data.people_outside))}
      </p>
      <ul className="space-y-1.5">
        {GAP_CLASSES.map((cls: GapClass) => (
          <li key={cls} className="flex items-center gap-2" data-gap-class={cls}>
            <span className="h-3.5 w-3.5 flex-none rounded-[3px] border border-black/10" style={{ background: GAP_CLASS_COLORS[cls] }} aria-hidden="true" />
            <span className="min-w-0 flex-1 text-ink">{gapClassLabel(cls, t)}</span>
            <span className="text-slate tabular-nums">{t.dss.gapPeople.replace('{count}', formatCount(Math.round(byClass.get(cls)?.population ?? 0)))}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 border-t border-line pt-3" data-gap-critical>
        <p className="flex items-center gap-2 font-semibold text-ink">
          <span className="h-3.5 w-3.5 flex-none rounded-[3px] border-2" style={{ borderColor: GAP_CRITICAL_COLOR }} aria-hidden="true" />
          {t.dss.gapCritical}
        </p>
        <p className="mt-1 text-[12px] text-slate">{t.dss.gapCriticalRule.replace('{p75}', formatP75(data.threshold.p75_population)).replace('{year}', yearText)}</p>
        <p className="mt-1 text-ink tabular-nums">
          {t.dss.gapCriticalSummary.replace('{cells}', formatCount(critical.cells)).replace('{people}', formatCount(Math.round(critical.people)))}
        </p>
      </div>

      <ul className="mt-4 space-y-1.5 border-t border-line pt-3 text-[12px] text-slate">
        <li className="flex items-center gap-2">
          <span className="h-3 w-4 flex-none rounded-[2px] border-[1.5px] border-dashed border-[#2E7D5B] bg-[#2E7D5B]/10" aria-hidden="true" />
          {t.dss.gapServiceArea}
        </li>
        <li className="flex items-center gap-2">
          <span className="h-0 w-4 flex-none border-t-2 border-[#374151]" aria-hidden="true" />
          {boundaryLabel ?? t.dss.gapBoundary}
        </li>
      </ul>
    </div>
  )
}
