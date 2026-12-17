import { KPI_ICONS } from './kpiIcons'
import { getEquationInputs, type EquationInputs } from '../../data/equationInputs'
import { formatKpiValue, KPI_GROUPS, kpiGroupLabel, kpiHeading, kpiTone, kpiValue, type KpiId } from '../../data/kpiMetrics'
import type { AreaRow } from '../../data/results'
import { formatAreaSqKm } from '../../i18n/formatArea'
import type { Language } from '../../i18n/LanguageContext'
import type { Strings } from '../../i18n/strings'

export type CompareItem = {
  key: string
  /** The area's name. */
  title: string
  /** Its level: "Whole city", "District", or "Sub-district · <district>". */
  levelText: string
  /** Only when the columns' years differ (compare years); otherwise the year is in the card title. */
  yearText?: string
  color: string
  row: AreaRow | undefined
}

/** Label column width; area columns share the rest of the card equally, between these limits. */
export const LABEL_COLUMN_PX = 220
export const AREA_COLUMN_MIN_PX = 140
export const AREA_COLUMN_MAX_PX = 260

/** The table's width limits for n areas: it fills the card up to the max (then it is centered), and scrolls only below the min. */
function gridWidthLimits(areaCount: number): { min: number; max: number } {
  return { min: LABEL_COLUMN_PX + areaCount * AREA_COLUMN_MIN_PX, max: LABEL_COLUMN_PX + areaCount * AREA_COLUMN_MAX_PX }
}

/** The two equation results: tinted rows with bold values. */
const RESULT_ROWS: readonly KpiId[] = ['opsShare', 'accessibility']

/** Only access % gets a bar: its 0–100% scale is fixed and meaningful (a share-of-OPS bar scaled to the row maximum made one outlier look "full"). */
const BAR_ROWS: Partial<Record<KpiId, number>> = { accessibility: 100 }

/** OPS area in this table: always km² with 3 decimals (one unit per row; small areas are not rounded to 0.01). */
const OPS_AREA_DECIMALS = 3

function formatGridValue(input: EquationInputs, id: KpiId, language: Language): string {
  return id === 'opsArea' ? formatAreaSqKm(kpiValue(input, id), language, OPS_AREA_DECIMALS) : formatKpiValue(input, id, language)
}

/**
 * The Comparison page's "Key metrics": the Dashboard's eight figures (same
 * order, groups, labels and formatting — data/kpiMetrics.ts — except OPS
 * area, always km² with 3 decimals here) as a table: metrics as rows under
 * the two equation labels, one column per compared area (or year) in the
 * order added, values centered under the area's name. No reference area, no
 * differences, no ranking: each area's values stand on their own.
 *
 * The table fills the card: a fixed label column, area columns sharing the
 * rest equally (AREA_COLUMN_MIN_PX–AREA_COLUMN_MAX_PX); once every column is
 * at its max, the table block is centered.
 *
 * The two equation results (share of OPS, access %) are tinted and bold;
 * only access % gets a bar (in the area's series color, on 0–100%).
 */
export function CompareKpiGrid({ items, t, language }: { items: CompareItem[]; t: Strings; language: Language }) {
  const inputs = items.map((item) => (item.row ? getEquationInputs(item.row) : null))
  const limits = gridWidthLimits(items.length)
  return (
    <div className="overflow-x-auto">
      <div className="mx-auto" style={{ minWidth: limits.min, maxWidth: limits.max }} data-grid-block>
        <table className="w-full table-fixed border-collapse text-[12.5px]">
          <colgroup>
            <col style={{ width: LABEL_COLUMN_PX }} />
            {items.map((item) => (
              <col key={item.key} />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="pb-2 text-left">
                <span className="sr-only">{t.compare.metricColumnLabel}</span>
              </th>
              {items.map((item) => (
                <th key={item.key} scope="col" className="px-2 pb-2 text-center align-bottom font-normal">
                  <span className="flex items-center justify-center gap-1.5">
                    <span className="h-2.5 w-2.5 flex-none rounded-[3px]" style={{ background: item.color }} />
                    <span className="truncate text-[12.5px] font-bold text-ink" title={item.title}>
                      {item.title}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-slate" title={item.levelText}>
                    {item.levelText}
                  </span>
                  {item.yearText && <span className="block text-[11px] font-semibold text-ink">{item.yearText}</span>}
                </th>
              ))}
            </tr>
          </thead>
          {KPI_GROUPS.map((group, groupIndex) => (
            <tbody key={group.id}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={items.length + 1}
                  className={`pb-1 text-left text-[11.5px] font-bold text-mist ${groupIndex === 0 ? 'pt-2.5' : 'pt-5'}`}
                >
                  {kpiGroupLabel(group.id, t)}
                </th>
              </tr>
              {group.kpis.map((id) => (
                <MetricRow key={id} id={id} items={items} inputs={inputs} t={t} language={language} />
              ))}
            </tbody>
          ))}
        </table>
        <p className="mt-3 text-[11px] text-mist">{t.compare.populationNote}</p>
      </div>
    </div>
  )
}

function MetricRow({ id, items, inputs, t, language }: { id: KpiId; items: CompareItem[]; inputs: (EquationInputs | null)[]; t: Strings; language: Language }) {
  const isResult = RESULT_ROWS.includes(id)
  const barMax = BAR_ROWS[id]
  const tone = kpiTone(id)
  return (
    <tr className={`border-t border-line/40 ${isResult ? 'bg-green-50/70' : ''}`} data-result={isResult || undefined}>
      <th scope="row" className="py-1.5 pl-1.5 pr-2 text-left font-semibold text-ink">
        <span className="flex items-center gap-2">
          <span
            className={`flex h-6 w-6 flex-none items-center justify-center rounded-[7px] [&_svg]:h-3.5 [&_svg]:w-3.5 ${
              tone === 'amber' ? 'bg-accent-100 text-accent-700' : 'bg-green-100 text-green-700'
            }`}
          >
            {KPI_ICONS[id]}
          </span>
          <span className="min-w-0">{kpiHeading(id, t)}</span>
        </span>
      </th>
      {items.map((item, index) => {
        const input = inputs[index]
        const value = input ? kpiValue(input, id) : null
        return (
          <td key={item.key} className="px-2 py-1.5 text-center align-middle">
            {input && value !== null ? (
              <>
                <span className={`block text-ink tabular-nums ${isResult ? 'font-bold' : 'font-normal'}`}>{formatGridValue(input, id, language)}</span>
                {barMax !== undefined && (
                  <span className="mx-auto mt-1 block h-1 w-[96px] rounded-full bg-white" aria-hidden="true" data-bar>
                    <span
                      className="block h-1 rounded-full"
                      style={{ width: `${Math.min(100, Math.max(2, (value / barMax) * 100))}%`, background: item.color }}
                    />
                  </span>
                )}
              </>
            ) : (
              <span className="text-mist">—</span>
            )}
          </td>
        )
      })}
    </tr>
  )
}
