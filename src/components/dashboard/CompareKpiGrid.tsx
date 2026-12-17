import { KPI_ICONS } from './kpiIcons'
import { getEquationInputs, type EquationInputs } from '../../data/equationInputs'
import { formatKpiValue, KPI_GROUPS, kpiGroupLabel, kpiHeading, kpiTone, kpiValue, type KpiId } from '../../data/kpiMetrics'
import type { AreaRow } from '../../data/results'
import type { Language } from '../../i18n/LanguageContext'
import type { Strings } from '../../i18n/strings'

export type CompareItem = {
  key: string
  /** The area's name. */
  title: string
  /** Its level: "Bangkok", "District", or "Sub-district · <district>". */
  levelText: string
  /** Only when the columns' years differ (compare years); otherwise the year is in the card title. */
  yearText?: string
  color: string
  row: AreaRow | undefined
}

/** Fixed column widths, so values sit under their area's name instead of drifting to the far right of a wide card. */
export const LABEL_COLUMN_PX = 200
export const AREA_COLUMN_PX = 150

/** The two equation results — tinted rows, bold values, and the only rows with bars. The number is what the bar is scaled to (null = the row's largest value). */
const RESULT_ROWS: Partial<Record<KpiId, number | null>> = { opsShare: null, accessibility: 100 }

/**
 * The Comparison page's "Key metrics": the Dashboard's eight figures (same
 * order, groups, labels and formatting — data/kpiMetrics.ts) as a compact,
 * left-aligned table — metrics as rows under the two equation labels, one
 * fixed-width column per compared area (or year) in the order added, values
 * centered under the area's name. No reference area, no differences, no
 * ranking: each area's values stand on their own.
 *
 * Only the two equation results (share of OPS, access %) are emphasized and
 * get a bar in the area's series color. Areas, counts and populations get
 * none: compared areas can be of mixed levels (Bangkok next to
 * sub-districts), so bars of absolute sizes would mean nothing.
 */
export function CompareKpiGrid({ items, t, language }: { items: CompareItem[]; t: Strings; language: Language }) {
  const inputs = items.map((item) => (item.row ? getEquationInputs(item.row) : null))
  const width = LABEL_COLUMN_PX + items.length * AREA_COLUMN_PX
  return (
    <div className="overflow-x-auto">
      <table className="table-fixed border-collapse text-[12.5px]" style={{ width }}>
        <colgroup>
          <col style={{ width: LABEL_COLUMN_PX }} />
          {items.map((item) => (
            <col key={item.key} style={{ width: AREA_COLUMN_PX }} />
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
  )
}

function MetricRow({ id, items, inputs, t, language }: { id: KpiId; items: CompareItem[]; inputs: (EquationInputs | null)[]; t: Strings; language: Language }) {
  const values = inputs.map((input) => (input ? kpiValue(input, id) : null))
  const isResult = id in RESULT_ROWS
  const rowMax = RESULT_ROWS[id] ?? Math.max(0, ...values.filter((v): v is number => v !== null))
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
        const value = values[index]
        return (
          <td key={item.key} className="px-2 py-1.5 text-center align-middle">
            {input && value !== null ? (
              <>
                <span className={`block text-ink tabular-nums ${isResult ? 'font-bold' : 'font-normal'}`}>{formatKpiValue(input, id, language)}</span>
                {isResult && (
                  <span className="mx-auto mt-1 block h-1 w-[96px] rounded-full bg-white" aria-hidden="true" data-bar>
                    <span
                      className="block h-1 rounded-full"
                      style={{ width: `${rowMax > 0 ? Math.max(2, (value / rowMax) * 100) : 0}%`, background: item.color }}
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
