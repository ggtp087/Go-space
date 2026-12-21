import { useId, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Select } from '../ui/Select'
import { DssInfo, LabelChip } from './DssParts'
import { adviceText, formatSqmPerPerson } from './dssText'
import { RECOMMEND_YEAR } from '../../data/dssRecommend'
import {
  DEFAULT_TARGET_PCT,
  parseTargetText,
  useDssTargets,
  useTargetParam,
  type TargetMeasures,
  type TargetsResponse,
  type TargetSubdistrictRow,
} from '../../data/dssTargets'
import { formatCount } from '../../data/opsCounts'
import { useSessionEndedOn401 } from '../../data/useSessionEndedOn401'
import { formatYear } from '../../i18n/formatYear'
import { useLanguage } from '../../i18n/LanguageContext'
import { formatPct, PCT_DECIMALS } from '../../lib/format'

function formatTarget(value: number): string {
  return formatPct(value, Number.isInteger(value) ? 0 : 1)
}

/** The user's access target (0-100, kept in the URL). Applies when the typed value is valid. */
export function TargetInput({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const { t } = useLanguage()
  const id = useId()
  const [text, setText] = useState(String(value))
  // Follow outside changes (e.g. the URL) without an effect: reset the text when the value changes.
  const [shownValue, setShownValue] = useState(value)
  if (shownValue !== value) {
    setShownValue(value)
    if (parseTargetText(text) !== value) setText(String(value))
  }
  const invalid = parseTargetText(text) === null
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[12.5px] font-semibold text-ink">
        {t.dss.tgTargetInput}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          data-target-input
          inputMode="decimal"
          value={text}
          aria-invalid={invalid}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            setText(event.target.value)
            const parsed = parseTargetText(event.target.value)
            if (parsed !== null) onChange(parsed)
          }}
          onBlur={() => invalid && setText(String(value))}
          className={`h-[38px] w-24 rounded-lg border bg-white px-3 text-[13px] text-ink tabular-nums outline-none focus:border-green-600 ${invalid ? 'border-red-400' : 'border-line-2'}`}
        />
        <span id={`${id}-hint`} className={`text-[12px] ${invalid ? 'text-red-700' : 'text-slate'}`}>
          {invalid ? t.dss.tgTargetInvalid : t.dss.tgTargetHint}
        </span>
      </div>
    </div>
  )
}

/** The three measures: access target gap, 800 m access, OPS m² per person. */
export function TargetMeasureGrid({ data, measures }: { data: TargetsResponse; measures: TargetMeasures }) {
  const { t, language } = useLanguage()
  const yearText = formatYear(data.year, language)
  const met = measures.gap_pct_points <= 0
  const green = data.green_target_sqm_per_person
  const box = 'rounded-[14px] border border-line bg-card p-4'
  const heading = (title: string, info: ReactNode) => (
    <div className="flex items-center gap-1.5">
      <p className="text-[12.5px] font-bold text-ink">{title}</p>
      {info}
    </div>
  )
  return (
    <div className="grid grid-cols-3 gap-4">
      <div className={box} data-measure="access">
        {heading(
          t.dss.tgAccessTitle,
          <DssInfo name={t.dss.tgInfoTargetName} answers={t.dss.tgInfoTargetAnswers.replace('{year}', yearText)} decides={t.dss.tgInfoTargetDecides} />,
        )}
        <p className="mt-1 text-[12px] text-slate">
          {t.dss.tgAccessNow.replace('{access}', formatPct(measures.access_pct, PCT_DECIMALS.access_pct)).replace('{target}', formatTarget(measures.target_pct))}
        </p>
        {met ? (
          <p className="mt-2 text-[20px] font-bold text-green-700" data-target-met>
            {t.dss.tgTargetMet}
          </p>
        ) : (
          <>
            <p className="mt-2 text-[20px] font-bold text-ink tabular-nums" data-people-needed>
              {t.dss.tgPeopleNeeded.replace('{count}', formatCount(Math.round(measures.people_needed)))}
            </p>
            <p className="mt-1 text-[12.5px] text-ink tabular-nums" data-gap-points>
              {t.dss.tgGapPoints.replace('{points}', measures.gap_pct_points.toFixed(1))}
            </p>
          </>
        )}
        <p className="mt-2 text-[12px] font-semibold text-amber-800" data-target-note>
          {t.dss.tgAreaNote}
        </p>
      </div>

      <div className={box} data-measure="800m">
        {heading(t.dss.tg800Title, <DssInfo name={t.dss.tgInfo800Name} answers={t.dss.tgInfo800Answers.replace('{year}', yearText)} decides={t.dss.tgInfo800Decides} />)}
        <p className="mt-1 text-[12px] text-slate">{t.dss.tg800Sub}</p>
        <p className="mt-2 text-[20px] font-bold text-ink tabular-nums" data-access-800>
          {formatPct(measures.access_800m_pct, PCT_DECIMALS.access_pct)}
        </p>
        <p className="mt-1 text-[12.5px] text-ink tabular-nums">{t.dss.tg800People.replace('{count}', formatCount(Math.round(measures.access_800m_people)))}</p>
        <p className="mt-1 text-[12px] text-slate">{t.dss.tg800Compare.replace('{pct}', formatPct(measures.access_pct, PCT_DECIMALS.access_pct))}</p>
      </div>

      <div className={box} data-measure="area">
        {heading(t.dss.tgAreaTitle, <DssInfo name={t.dss.tgInfoAreaName} answers={t.dss.tgInfoAreaAnswers.replace('{year}', yearText)} decides={t.dss.tgInfoAreaDecides} />)}
        <p className="mt-2 text-[20px] font-bold text-ink tabular-nums" data-sqm-per-person>
          {t.dss.tgAreaUnit.replace('{value}', formatSqmPerPerson(measures.ops_sqm_per_person))}
        </p>
        <p className="mt-1 text-[12.5px] text-ink">
          {t.dss.tgAreaTarget.replace('{target}', String(green))} ·{' '}
          <span className="tabular-nums">{t.dss.tgAreaOfTarget.replace('{pct}', formatPct((measures.ops_sqm_per_person / green) * 100, 0))}</span>
        </p>
        <p className="mt-2 text-[12px] font-semibold text-amber-800" data-target-note>
          {t.dss.tgAreaNote}
        </p>
      </div>
      <p className="col-span-3 -mt-1 text-[11.5px] text-slate" data-citation>
        {t.dss.tgAreaCitation}
      </p>
    </div>
  )
}

/** Path to the access target through the sub-district's recommended sites (2025), or why it is hidden. */
export function TargetPath({ data }: { data: TargetsResponse }) {
  const { t, language } = useLanguage()
  const recYear = formatYear(RECOMMEND_YEAR, language)
  const path = data.path
  let body
  if (!path.available) {
    body = (
      <p className="text-[12.5px] text-slate" data-path-hidden={path.reason}>
        {(path.reason === 'year' ? t.dss.tgPathOnlyYear : t.dss.tgPathOnlySubdistrict).replaceAll('{year}', recYear)}
      </p>
    )
  } else {
    const pct = formatPct(path.reached_access_pct, PCT_DECIMALS.access_pct)
    const target = formatTarget(data.target_pct)
    let summary: string
    if (path.sites_needed === 0) summary = t.dss.tgPathAlready
    else if (path.sites_available === 0) summary = t.dss.tgPathNoSites
    else if (path.reached)
      summary = (path.sites_needed === 1 ? t.dss.tgPathReachedOne : t.dss.tgPathReachedMany)
        .replace('{count}', String(path.sites_needed))
        .replace('{pct}', pct)
        .replace('{target}', target)
    else summary = (path.sites_available === 1 ? t.dss.tgPathShortOne : t.dss.tgPathShortMany).replace('{count}', String(path.sites_available)).replace('{pct}', pct)
    const shown = path.sites_needed === 0 ? [] : path.reached ? path.sites.slice(0, path.sites_needed ?? 0) : path.sites
    body = (
      <>
        <p className={`text-[13.5px] font-semibold ${path.reached ? 'text-green-700' : 'text-ink'}`} data-path-summary>
          {summary}
        </p>
        {shown.length > 0 && (
          <ol className="mt-2 flex flex-wrap gap-2 text-[12px]">
            {shown.map((site) => (
              <li key={site.rank} className="rounded-full border border-line bg-bg px-2.5 py-1 text-ink tabular-nums" data-path-step={site.rank}>
                {t.dss.tgPathStep
                  .replace('{rank}', String(site.rank))
                  .replace('{people}', formatCount(Math.round(site.people_gained)))
                  .replace('{pct}', formatPct(site.subdistrict_access_after, PCT_DECIMALS.access_pct))}
              </li>
            ))}
          </ol>
        )}
        {path.label === 'hard_to_reach' && (
          <p className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-[12.5px] text-sky-900" data-path-advice>
            {t.dss.tgPathAdvice.replace('{advice}', adviceText('hard_to_reach', t))}
          </p>
        )}
      </>
    )
  }
  return (
    <div className="mt-4 rounded-[14px] border border-line p-4" data-target-path>
      <div className="mb-2 flex items-center gap-1.5">
        <p className="text-[12.5px] font-bold text-ink">{t.dss.tgPathTitle}</p>
        <DssInfo name={t.dss.tgInfoPathName} answers={t.dss.tgInfoPathAnswers} decides={t.dss.tgInfoPathDecides.replace('{year}', recYear)} />
      </div>
      {body}
    </div>
  )
}

function LoadState({ status, retry }: { status: string; retry: () => void }) {
  const { t } = useLanguage()
  return status === 'error' ? (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-[13px] text-red-700">
      <p className="font-semibold">{t.dss.tgLoadError}</p>
      <Button className="mt-3" variant="secondary" onClick={retry}>
        {t.common.retry}
      </Button>
    </div>
  ) : (
    <p role="status" className="text-[13px] text-slate">
      {t.dss.tgLoading}
    </p>
  )
}

/** /dss/subdistrict/:code — the "Targets" card. */
export function SubdistrictTargets({ year, code, name }: { year: number; code: string; name: string }) {
  const { t, language } = useLanguage()
  const [target, setTarget] = useTargetParam()
  const state = useDssTargets(year, code, target)
  useSessionEndedOn401(state.status === 'error' ? state.error : null)
  return (
    <Card className="mt-6" title={t.dss.tgTitle} subtitle={t.dss.tgSubtitle.replace('{name}', name).replace('{year}', formatYear(year, language))}>
      <div className="mb-4">
        <TargetInput value={target} onChange={setTarget} />
      </div>
      {state.status === 'ready' ? (
        <div data-targets-view="subdistrict">
          <TargetMeasureGrid data={state.data} measures={state.data.totals} />
          <TargetPath data={state.data} />
        </div>
      ) : (
        <LoadState status={state.status} retry={state.retry} />
      )}
    </Card>
  )
}

type SortKey = 'people_needed' | 'access_pct' | 'gap_pct_points' | 'access_800m_pct' | 'ops_sqm_per_person'

/** /dss "Furthest from target": Bangkok's measures and a sortable list of sub-districts. */
export function TargetsTab({ year }: { year: number }) {
  const { t, language } = useLanguage()
  const [target, setTarget] = useTargetParam()
  const state = useDssTargets(year, 'bangkok', target)
  useSessionEndedOn401(state.status === 'error' ? state.error : null)
  return (
    <div className="mt-6">
      <div className="mb-4">
        <TargetInput value={target} onChange={setTarget} />
      </div>
      {state.status === 'ready' ? (
        <div data-targets-view="bangkok">
          <h2 className="mb-3 text-[14.5px] font-bold text-ink">
            {t.dss.tgSubtitle.replace('{name}', language === 'th' ? state.data.area.name_th : state.data.area.name_en).replace('{year}', formatYear(year, language))}
          </h2>
          <TargetMeasureGrid data={state.data} measures={state.data.totals} />
          <TargetPath data={state.data} />
          <TargetsTable data={state.data} target={target} />
        </div>
      ) : (
        <LoadState status={state.status} retry={state.retry} />
      )}
    </div>
  )
}

export function TargetsTable({ data, target }: { data: TargetsResponse; target: number }) {
  const { t, language } = useLanguage()
  const navigate = useNavigate()
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'people_needed', desc: true })
  const [district, setDistrict] = useState('all')
  const yearText = formatYear(data.year, language)

  const districtOptions = useMemo(() => {
    const byCode = new Map<string, string>()
    for (const row of data.subdistricts) byCode.set(row.district_code, language === 'th' ? row.district_name_th : row.district_name_en)
    const sorted = [...byCode].sort((a, b) => a[1].localeCompare(b[1], language === 'th' ? 'th' : 'en'))
    return [{ value: 'all', label: t.dss.filterAllDistricts }, ...sorted.map(([value, label]) => ({ value, label }))]
  }, [data.subdistricts, language, t.dss.filterAllDistricts])

  const rows = useMemo(() => {
    const shown = data.subdistricts.filter((row) => district === 'all' || row.district_code === district)
    return [...shown].sort((a, b) => {
      const diff = a[sort.key] - b[sort.key]
      return (sort.desc ? -diff : diff) || a.subdistrict_code.localeCompare(b.subdistrict_code)
    })
  }, [data.subdistricts, district, sort])

  const columns: { key: SortKey; label: string; render: (row: TargetSubdistrictRow) => string }[] = [
    { key: 'people_needed', label: t.dss.tgColPeopleNeeded, render: (row) => formatCount(Math.round(row.people_needed)) },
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
      title={t.dss.tgListTitle}
      info={<DssInfo name={t.dss.tgInfoListName} answers={t.dss.tgInfoListAnswers.replace('{year}', yearText)} decides={t.dss.tgInfoListDecides} />}
    >
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <Select className="w-56" label={t.dss.filterDistrict} options={districtOptions} value={district} onChange={(event) => setDistrict(event.target.value)} />
        <p className="mb-2.5 ml-auto text-[12px] text-slate">
          {t.dss.showing.replace('{shown}', formatCount(rows.length)).replace('{total}', formatCount(data.subdistricts.length))}
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]" data-targets-table>
          <thead>
            <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
              <th scope="col" className={`${th} text-right`}>{t.dss.colRank}</th>
              <th scope="col" className={`${th} text-left`}>{t.dss.colSubdistrict}</th>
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
              const href = `/dss/subdistrict/${row.subdistrict_code}${query}`
              const name = language === 'th' ? row.subdistrict_name_th : row.subdistrict_name_en
              return (
                <tr key={row.subdistrict_code} data-code={row.subdistrict_code} onClick={() => navigate(href)} className="cursor-pointer border-b border-line/60 hover:bg-green-50/60">
                  <td className="px-2.5 py-2 text-right text-slate tabular-nums">{i + 1}</td>
                  <td className="px-2.5 py-2">
                    <Link to={href} aria-label={t.dss.openRow.replace('{name}', name)} className="font-semibold text-ink hover:text-green-700" onClick={(event) => event.stopPropagation()}>
                      {name}
                    </Link>{' '}
                    <span className="text-slate">({language === 'th' ? row.district_name_th : row.district_name_en})</span>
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
