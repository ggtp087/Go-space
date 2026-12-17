import { KPI_ICONS } from './kpiIcons'
import { getEquationInputs, type EquationInputs } from '../../data/equationInputs'
import { formatKpiValue, KPI_GROUPS, kpiGroupLabel, kpiHeading, kpiTone, kpiValue, type KpiId } from '../../data/kpiMetrics'
import type { AreaRow } from '../../data/results'
import type { Language } from '../../i18n/LanguageContext'
import type { Strings } from '../../i18n/strings'

export type CompareItem = { key: string; title: string; subtitle: string; color: string; row: AreaRow | undefined }

/**
 * The Comparison page's "Key metrics": the Dashboard's eight figures (same
 * order, groups, labels and formatting — data/kpiMetrics.ts) as a grid with
 * the metrics as rows, grouped under the two equation labels, and one column
 * per compared area (or year) in the order they were added. No reference
 * area and no differences: each area's values stand on their own.
 *
 * Only the two percentages get a thin bar in the area's series color (share
 * of OPS scaled to the row's largest value, access % to 100%). Areas, counts
 * and populations get none: compared areas can be of mixed levels (Bangkok
 * next to sub-districts), so bars of absolute sizes would mean nothing.
 */
export function CompareKpiGrid({ items, t, language }: { items: CompareItem[]; t: Strings; language: Language }) {
  const inputs = items.map((item) => (item.row ? getEquationInputs(item.row) : null))
  return (
    <div>
      <table className="w-full table-fixed border-collapse text-[12.5px]">
        <colgroup>
          <col className="w-[210px]" />
          {items.map((item) => (
            <col key={item.key} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="pb-2 text-left">
              <span className="sr-only">{t.compare.metricColumnLabel}</span>
            </th>
            {items.map((item) => (
              <th key={item.key} scope="col" className="px-2 pb-2 text-right align-bottom font-normal">
                <span className="flex items-center justify-end gap-1.5">
                  <span className="h-2.5 w-2.5 flex-none rounded-[3px]" style={{ background: item.color }} />
                  <span className="truncate text-[12.5px] font-bold text-ink" title={item.title}>
                    {item.title}
                  </span>
                </span>
                <span className="block truncate text-[11px] text-slate" title={item.subtitle}>
                  {item.subtitle}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        {KPI_GROUPS.map((group) => (
          <tbody key={group.id}>
            <tr>
              <th scope="colgroup" colSpan={items.length + 1} className="border-t border-line pb-1 pt-3 text-left text-[11.5px] font-bold text-mist">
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

/** The rows that get bars, and the value their bars are scaled to (null = the row's largest value). */
const BAR_SCALE: Partial<Record<KpiId, number | null>> = { opsShare: null, accessibility: 100 }

function MetricRow({ id, items, inputs, t, language }: { id: KpiId; items: CompareItem[]; inputs: (EquationInputs | null)[]; t: Strings; language: Language }) {
  const values = inputs.map((input) => (input ? kpiValue(input, id) : null))
  const hasBars = id in BAR_SCALE
  const rowMax = BAR_SCALE[id] ?? Math.max(0, ...values.filter((v): v is number => v !== null))
  const tone = kpiTone(id)
  return (
    <tr className="border-t border-line/60">
      <th scope="row" className="py-2 pr-2 text-left font-semibold text-ink">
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
          <td key={item.key} className="px-2 py-2 text-right align-middle">
            {input && value !== null ? (
              <>
                <span className="block font-bold text-ink tabular-nums">{formatKpiValue(input, id, language)}</span>
                {hasBars && (
                  <span className="mt-1 block h-1 w-full rounded-full bg-bg" aria-hidden="true" data-bar>
                    <span
                      className="ml-auto block h-1 rounded-full"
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
