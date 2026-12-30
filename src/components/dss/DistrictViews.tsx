import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { SegmentedControl } from '../ui/SegmentedControl'
import { DssInfo, LabelChip, PeopleWithoutAccessDefinition } from './DssParts'
import { adviceText, formatSqmPerPerson } from './dssText'
import { DSS_LABEL_KEYS, type DssLabelKey } from '../../data/dss'
import { districtRowName, useDistrictPriority, type DistrictPriorityResponse, type DssLevel } from '../../data/dssDistrict'
import { DEFAULT_TARGET_PCT, type TargetDistrictRow, type TargetsResponse } from '../../data/dssTargets'
import { formatCount } from '../../data/opsCounts'
import { useSessionEndedOn401 } from '../../data/useSessionEndedOn401'
import { formatYear } from '../../i18n/formatYear'
import { useLanguage } from '../../i18n/LanguageContext'
import { formatPct, PCT_DECIMALS } from '../../lib/format'

/** "Sub-district / District" (แขวง / เขต) for the Priority, Furthest from target and Unserved people rising tabs. */
export function LevelSwitch({ value, onChange }: { value: DssLevel; onChange: (level: DssLevel) => void }) {
  const { t } = useLanguage()
  return (
    <div role="group" aria-label={t.dss.levelLabel} className="flex items-center gap-2" data-level-switch>
      <span className="text-[12.5px] font-semibold text-slate">{t.dss.levelLabel}</span>
      <SegmentedControl
        value={value}
        onChange={(next) => onChange(next as DssLevel)}
        options={[
          { value: 'subdistrict', label: t.dss.levelSubdistrict },
          { value: 'district', label: t.dss.levelDistrict },
        ]}
        fitContent
      />
    </div>
  )
}

const COUNT_CLASSES: Record<DssLabelKey, string> = {
  few_ops: 'bg-accent-100 text-accent-700',
  hard_to_reach: 'bg-sky-100 text-sky-800',
  none: 'bg-bg text-slate',
}

/** How many of a district's sub-districts carry each sub-district label (same colours as the label chips). */
export function SubdistrictLabelCounts({ counts }: { counts: Record<DssLabelKey, number> }) {
  const { t } = useLanguage()
  const aria = t.dss.subdistrictLabelsAria.replace('{few}', String(counts.few_ops)).replace('{hard}', String(counts.hard_to_reach)).replace('{none}', String(counts.none))
  return (
    <span className="inline-flex items-center gap-1" role="img" aria-label={aria} title={aria} data-subdistrict-labels={`${counts.few_ops}-${counts.hard_to_reach}-${counts.none}`}>
      {DSS_LABEL_KEYS.map((key) => (
        <span key={key} className={`inline-flex min-w-[26px] justify-center rounded-full px-2 py-[3px] text-[11.5px] font-semibold tabular-nums ${COUNT_CLASSES[key]}`}>
          {counts[key]}
        </span>
      ))}
    </span>
  )
}

/** /dss?level=district, Priority: the 50 districts ranked by people without access. */
export function DistrictPriorityTab({ year }: { year: number }) {
  const { t } = useLanguage()
  const state = useDistrictPriority(year)
  useSessionEndedOn401(state.status === 'error' ? state.error : null)
  if (state.status === 'error')
    return (
      <div role="alert" className="mt-6 rounded-[14px] border border-red-200 bg-red-50 p-5 text-[13px] text-red-700">
        <p className="font-semibold">{t.dss.loadError}</p>
        <Button className="mt-3" variant="secondary" onClick={state.retry}>
          {t.common.retry}
        </Button>
      </div>
    )
  if (state.status !== 'ready')
    return (
      <p role="status" className="mt-6 text-[13px] text-slate">
        {t.dss.loading}
      </p>
    )
  return <DistrictPriorityView data={state.data} />
}

export function DistrictPriorityView({ data }: { data: DistrictPriorityResponse }) {
  const { t, language } = useLanguage()
  const navigate = useNavigate()
  const [label, setLabel] = useState<'all' | DssLabelKey>('all')
  const yearText = formatYear(data.year, language)
  const medianText = formatPct(data.criteria.median_share_ops_pct, PCT_DECIMALS.share_ops_pct)
  const rows = data.rows.filter((row) => label === 'all' || (row.label ?? 'none') === label)
  const th = 'border-b border-line px-2.5 py-2'

  return (
    <>
      <section className="mt-6" aria-labelledby="dss-summary">
        <div className="mb-3 flex items-center gap-1.5">
          <h2 id="dss-summary" className="text-[14.5px] font-bold text-ink">
            {t.dss.infoSummaryName} · {yearText}
          </h2>
          <DssInfo
            name={t.dss.infoCriteriaName}
            answers={t.dss.infoDistrictCriteriaAnswers.replace('{median}', medianText).replace('{year}', yearText)}
            decides={t.dss.infoDistrictCriteriaDecides}
          />
        </div>
        <PeopleWithoutAccessDefinition className="-mt-1.5 mb-3" />
        <div className="grid grid-cols-4 gap-4">
          <div className="rounded-[14px] border border-line bg-card p-4" data-summary="bangkok">
            <p className="text-[12px] font-semibold text-slate">{t.dss.summaryBangkokTitle}</p>
            <p className="mt-1.5 text-[22px] font-bold text-ink tabular-nums">{formatCount(Math.round(data.bangkok.people_without_access))}</p>
            <p className="mt-1 text-[12px] text-slate">
              {t.dss.summaryBangkokHintDistricts.replace('{access}', formatPct(data.bangkok.access_pct, PCT_DECIMALS.access_pct)).replace('{count}', formatCount(data.rows.length))}
            </p>
          </div>
          {DSS_LABEL_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setLabel((current) => (current === key ? 'all' : key))}
              aria-pressed={label === key}
              className={`rounded-[14px] border bg-card p-4 text-left ${label === key ? 'border-green-700' : 'border-line'}`}
              data-summary={key}
            >
              <LabelChip label={key === 'none' ? null : key} />
              <p className="mt-2 text-[22px] font-bold text-ink tabular-nums">{t.dss.summaryDistricts.replace('{count}', formatCount(data.labels[key].districts))}</p>
              <p className="mt-1 text-[12px] text-slate">{t.dss.summaryPeople.replace('{count}', formatCount(Math.round(data.labels[key].people_without_access)))}</p>
            </button>
          ))}
        </div>
      </section>

      <Card
        className="mt-6"
        title={t.dss.tableTitleDistrict}
        info={<DssInfo name={t.dss.infoRankingName} answers={t.dss.infoDistrictRankingAnswers} decides={t.dss.infoRankingDecides} />}
      >
        <p className="mb-3 text-[12px] text-slate">
          {t.dss.showing.replace('{shown}', formatCount(rows.length)).replace('{total}', formatCount(data.rows.length))}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]" data-district-priority>
            <thead>
              <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
                <th scope="col" className={`${th} text-right`}>{t.dss.colRank}</th>
                <th scope="col" className={`${th} text-left`}>{t.dss.colDistrict}</th>
                <th scope="col" className={`${th} text-right`}>{t.dss.colPeople}</th>
                <th scope="col" className={`${th} text-right`}>{t.dss.colAccess}</th>
                <th scope="col" className={`${th} text-right`}>{t.dss.colShare}</th>
                <th scope="col" className={`${th} text-right`}>{t.dss.colRankByAccess}</th>
                <th scope="col" className={`${th} text-left`}>{t.dss.colLabel}</th>
                <th scope="col" className={`${th} text-left`}>{t.dss.colSubdistrictLabels}</th>
                <th scope="col" className={`${th} text-left`}>{t.dss.colAdvice}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const href = `/dss/district/${row.district_code}`
                const name = districtRowName(row, language)
                return (
                  <tr key={row.district_code} data-code={row.district_code} onClick={() => navigate(href)} className="cursor-pointer border-b border-line/60 hover:bg-green-50/60">
                    <td className="px-2.5 py-2 text-right font-semibold text-ink tabular-nums">{row.rank}</td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <Link to={href} aria-label={t.dss.openRow.replace('{name}', name)} className="font-semibold text-ink hover:text-green-700" onClick={(event) => event.stopPropagation()}>
                        {name}
                      </Link>
                    </td>
                    <td className="px-2.5 py-2 text-right font-semibold text-ink tabular-nums">{formatCount(Math.round(row.people_without_access))}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{formatPct(row.access_pct, PCT_DECIMALS.access_pct)}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{formatPct(row.share_ops_pct, PCT_DECIMALS.share_ops_pct)}</td>
                    <td className="px-2.5 py-2 text-right text-slate tabular-nums">{row.rank_by_access_pct}</td>
                    <td className="px-2.5 py-2">
                      <LabelChip label={row.label} />
                    </td>
                    <td className="px-2.5 py-2">
                      <SubdistrictLabelCounts counts={row.subdistrict_labels} />
                    </td>
                    <td className="px-2.5 py-2 text-[12.5px] text-slate">{adviceText(row.label, t)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 && <p className="py-6 text-center text-[13px] text-slate">{t.dss.noRows}</p>}
        </div>
      </Card>
    </>
  )
}

type DistrictSortKey = 'people_needed' | 'access_pct' | 'gap_pct_points' | 'access_800m_pct' | 'ops_sqm_per_person'

/** /dss?tab=targets&level=district: the 50 districts by people still needed; the ⓘ explains why their sum exceeds Bangkok's. */
export function DistrictTargetsTable({ data, target }: { data: TargetsResponse; target: number }) {
  const { t, language } = useLanguage()
  const navigate = useNavigate()
  const [sort, setSort] = useState<{ key: DistrictSortKey; desc: boolean }>({ key: 'people_needed', desc: true })
  const districts = useMemo(() => data.districts ?? [], [data.districts])
  const rows = useMemo(
    () => [...districts].sort((a, b) => (sort.desc ? b[sort.key] - a[sort.key] : a[sort.key] - b[sort.key]) || a.district_code.localeCompare(b.district_code)),
    [districts, sort],
  )
  const yearText = formatYear(data.year, language)
  const sum = districts.reduce((n, r) => n + Math.ceil(r.people_needed), 0)
  const columns: { key: DistrictSortKey; label: string; render: (row: TargetDistrictRow) => string }[] = [
    { key: 'people_needed', label: t.dss.tgColPeopleNeeded, render: (row) => formatCount(Math.ceil(row.people_needed)) },
    { key: 'access_pct', label: t.dss.colAccess, render: (row) => formatPct(row.access_pct, PCT_DECIMALS.access_pct) },
    { key: 'gap_pct_points', label: t.dss.tgColGap, render: (row) => row.gap_pct_points.toFixed(1) },
    { key: 'access_800m_pct', label: t.dss.tgCol800, render: (row) => formatPct(row.access_800m_pct, PCT_DECIMALS.access_pct) },
    { key: 'ops_sqm_per_person', label: t.dss.tgColArea, render: (row) => formatSqmPerPerson(row.ops_sqm_per_person) },
  ]
  const query = target === DEFAULT_TARGET_PCT ? '' : `?target=${target}`
  const th = 'border-b border-line px-2.5 py-2'
  return (
    <Card
      className="mt-6"
      title={t.dss.tgListTitleDistrict}
      info={
        <DssInfo
          name={t.dss.tgInfoListName}
          answers={t.dss.tgInfoListDistrictAnswers.replace('{year}', yearText)}
          decides={t.dss.tgInfoListDistrictDecides.replace('{sum}', formatCount(sum)).replace('{bangkok}', formatCount(Math.ceil(data.totals.people_needed)))}
        />
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]" data-district-targets>
          <thead>
            <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
              <th scope="col" className={`${th} text-right`}>{t.dss.colRank}</th>
              <th scope="col" className={`${th} text-left`}>{t.dss.colDistrict}</th>
              {columns.map((col) => {
                const active = sort.key === col.key
                return (
                  <th key={col.key} scope="col" className={`${th} text-right`} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                    <button
                      type="button"
                      data-sort={col.key}
                      aria-label={t.dss.tgSortBy.replace('{name}', col.label)}
                      onClick={() => setSort((s) => ({ key: col.key, desc: s.key === col.key ? !s.desc : true }))}
                      className={`inline-flex items-center gap-1 uppercase hover:text-ink ${active ? 'text-ink' : ''}`}
                    >
                      {col.label}
                      <span aria-hidden="true">{active ? (sort.desc ? '↓' : '↑') : '↕'}</span>
                    </button>
                  </th>
                )
              })}
              <th scope="col" className={`${th} text-left`}>{t.dss.colLabel}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const href = `/dss/district/${row.district_code}${query}`
              const name = districtRowName(row, language)
              return (
                <tr key={row.district_code} data-code={row.district_code} onClick={() => navigate(href)} className="cursor-pointer border-b border-line/60 hover:bg-green-50/60">
                  <td className="px-2.5 py-2 text-right text-slate tabular-nums">{i + 1}</td>
                  <td className="px-2.5 py-2 whitespace-nowrap">
                    <Link to={href} aria-label={t.dss.openRow.replace('{name}', name)} className="font-semibold text-ink hover:text-green-700" onClick={(event) => event.stopPropagation()}>
                      {name}
                    </Link>
                  </td>
                  {columns.map((col) => (
                    <td key={col.key} className={`px-2.5 py-2 text-right tabular-nums ${col.key === 'people_needed' ? 'font-semibold text-ink' : ''}`}>
                      {col.render(row)}
                    </td>
                  ))}
                  <td className="px-2.5 py-2">
                    <LabelChip label={row.label} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
