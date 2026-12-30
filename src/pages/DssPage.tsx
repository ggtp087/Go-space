import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Select } from '../components/ui/Select'
import { SegmentedControl } from '../components/ui/SegmentedControl'
import { YearSelect } from '../components/ui/YearSelect'
import { DssInfo, LabelChip, PeopleWithoutAccessDefinition } from '../components/dss/DssParts'
import { CityRecommendations } from '../components/dss/RecommendSections'
import { TargetsTab } from '../components/dss/Targets'
import { AlertsTab } from '../components/dss/Change'
import { DistrictPriorityTab, LevelSwitch } from '../components/dss/DistrictViews'
import { useDssLevel } from '../data/dssDistrict'
import { RECOMMEND_YEAR } from '../data/dssRecommend'
import { adviceText, labelText } from '../components/dss/dssText'
import { DSS_LABEL_KEYS, districtName, subdistrictName, useDssPriority, type DssLabelKey, type DssPriorityResponse } from '../data/dss'
import { formatCount } from '../data/opsCounts'
import { useSessionEndedOn401 } from '../data/useSessionEndedOn401'
import { formatYear } from '../i18n/formatYear'
import { useLanguage } from '../i18n/LanguageContext'
import { formatPct, PCT_DECIMALS } from '../lib/format'
import { useYear } from '../state/YearContext'

type Tab = 'priority' | 'sites' | 'targets' | 'alerts'
const TABS: readonly Tab[] = ['priority', 'sites', 'targets', 'alerts']

/**
 * Decision Support. Function 1 ("Priority"): sub-districts ranked by people
 * without access, each with a rule-based cause label decided on the server.
 * Function 3 ("Top 20 sites"): the citywide recommended sites (2025 only).
 * Function 4 ("Furthest from target"): gap to the access target and other
 * targets. Function 5 ("Increase in people without access"): sub-districts
 * whose people without access increased. Priority, Furthest from target and
 * the increase alerts also work for the 50 districts (?level=district). The tab, level and
 * access target are kept in the URL (?tab=&level=&target=).
 */
export function DssPage() {
  const { t, language } = useLanguage()
  const { year, setYear, years } = useYear()
  const [params, setParams] = useSearchParams()
  const [level, setLevel] = useDssLevel()
  const tab: Tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'priority'
  const setTab = (next: Tab) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        if (next === 'priority') updated.delete('tab')
        else updated.set('tab', next)
        return updated
      },
      { replace: true },
    )

  return (
    <div className="flex-1 overflow-auto p-10">
      <h1 className="text-2xl font-bold text-ink">{t.pages.dssTitle}</h1>
      <p className="mt-1.5 max-w-2xl text-[13.5px] text-slate">{t.pages.dssDescription}</p>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={t.dss.tabsLabel}>
          <SegmentedControl
            value={tab}
            onChange={(value) => setTab(value as Tab)}
            options={[
              { value: 'priority', label: t.dss.tabPriority },
              { value: 'sites', label: t.dss.tabSites },
              { value: 'targets', label: t.dss.tabTargets },
              { value: 'alerts', label: t.dss.tabAlerts },
            ]}
            fitContent
          />
        </div>
        {tab === 'sites' ? (
          <p className="text-[13px] font-semibold text-slate" data-rec-year>
            {t.dss.recOnlyYear.replaceAll('{year}', formatYear(RECOMMEND_YEAR, language))}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            {/* The top 20 sites stay citywide: no level there. */}
            <LevelSwitch value={level} onChange={setLevel} />
            <YearSelect years={years} value={year} onChange={setYear} formatOption={(y) => `${t.dss.yearPrefix} ${formatYear(y, language)}`} />
          </div>
        )}
      </div>

      {tab === 'priority' && (level === 'district' ? <DistrictPriorityTab year={year} /> : <PriorityTab year={year} />)}
      {tab === 'sites' && <CityRecommendations />}
      {tab === 'targets' && <TargetsTab year={year} level={level} />}
      {tab === 'alerts' && <AlertsTab year={year} level={level} />}
    </div>
  )
}

function PriorityTab({ year }: { year: number }) {
  const { t } = useLanguage()
  const state = useDssPriority(year)
  useSessionEndedOn401(state.status === 'error' ? state.error : null)

  if (state.status === 'error') {
    return (
      <div role="alert" className="mt-6 rounded-[14px] border border-red-200 bg-red-50 p-5 text-[13px] text-red-700">
        <p className="font-semibold">{t.dss.loadError}</p>
        <Button className="mt-3" variant="secondary" onClick={state.retry}>
          {t.common.retry}
        </Button>
      </div>
    )
  }
  if (state.status !== 'ready') {
    return (
      <p role="status" className="mt-6 text-[13px] text-slate">
        {t.dss.loading}
      </p>
    )
  }
  return <PriorityView data={state.data} />
}

export function PriorityView({ data }: { data: DssPriorityResponse }) {
  const { t, language } = useLanguage()
  const navigate = useNavigate()
  const [district, setDistrict] = useState('all')
  const [label, setLabel] = useState<'all' | DssLabelKey>('all')
  const yearText = formatYear(data.year, language)
  const medianText = formatPct(data.criteria.median_share_ops_pct, PCT_DECIMALS.share_ops_pct)

  const districtOptions = useMemo(() => {
    const byCode = new Map<string, string>()
    for (const row of data.rows) byCode.set(row.district_code, districtName(row, language))
    const sorted = [...byCode].sort((a, b) => a[1].localeCompare(b[1], language === 'th' ? 'th' : 'en'))
    return [{ value: 'all', label: t.dss.filterAllDistricts }, ...sorted.map(([value, name]) => ({ value, label: name }))]
  }, [data.rows, language, t.dss.filterAllDistricts])

  const rows = data.rows.filter((row) => (district === 'all' || row.district_code === district) && (label === 'all' || (row.label ?? 'none') === label))

  return (
    <>
      <section className="mt-6" aria-labelledby="dss-summary">
        <div className="mb-3 flex items-center gap-1.5">
          <h2 id="dss-summary" className="text-[14.5px] font-bold text-ink">
            {t.dss.infoSummaryName} · {yearText}
          </h2>
          <DssInfo
            name={t.dss.infoSummaryName}
            answers={t.dss.infoSummaryAnswers.replace('{year}', yearText)}
            decides={t.dss.infoSummaryDecides}
          />
        </div>
        <PeopleWithoutAccessDefinition className="-mt-1.5 mb-3" />
        <div className="grid grid-cols-4 gap-4">
          <div className="rounded-[14px] border border-line bg-card p-4" data-summary="bangkok">
            <p className="text-[12px] font-semibold text-slate">{t.dss.summaryBangkokTitle}</p>
            <p className="mt-1.5 text-[22px] font-bold text-ink tabular-nums">{formatCount(Math.round(data.bangkok.people_without_access))}</p>
            <p className="mt-1 text-[12px] text-slate">
              {t.dss.summaryBangkokHint
                .replace('{access}', formatPct(data.bangkok.access_pct, PCT_DECIMALS.access_pct))
                .replace('{count}', formatCount(data.bangkok.subdistrict_count))}
            </p>
          </div>
          {DSS_LABEL_KEYS.map((key) => (
            <div key={key} className="rounded-[14px] border border-line bg-card p-4" data-summary={key}>
              <LabelChip label={key === 'none' ? null : key} />
              <p className="mt-2 text-[22px] font-bold text-ink tabular-nums">
                {t.dss.summarySubdistricts.replace('{count}', formatCount(data.labels[key].subdistricts))}
              </p>
              <p className="mt-1 text-[12px] text-slate">
                {t.dss.summaryPeople.replace('{count}', formatCount(Math.round(data.labels[key].people_without_access)))}
              </p>
            </div>
          ))}
        </div>
      </section>

      <Card
        className="mt-6"
        title={t.dss.tableTitle}
        info={<DssInfo name={t.dss.infoRankingName} answers={t.dss.infoRankingAnswers} decides={t.dss.infoRankingDecides} />}
      >
        <div className="mb-4 flex flex-wrap items-end gap-4">
          <Select
            className="w-56"
            label={t.dss.filterDistrict}
            options={districtOptions}
            value={district}
            onChange={(event) => setDistrict(event.target.value)}
          />
          <div className="flex items-end gap-1.5">
            <Select
              className="w-64"
              label={t.dss.filterLabel}
              options={[{ value: 'all', label: t.dss.filterAllLabels }, ...DSS_LABEL_KEYS.map((key) => ({ value: key, label: labelText(key, t) }))]}
              value={label}
              onChange={(event) => setLabel(event.target.value as 'all' | DssLabelKey)}
            />
            <span className="mb-2.5">
              <DssInfo
                name={t.dss.infoCriteriaName}
                answers={t.dss.infoCriteriaAnswers.replace('{median}', medianText).replace('{year}', yearText)}
                decides={t.dss.infoCriteriaDecides}
              />
            </span>
          </div>
          <p className="mb-2.5 ml-auto text-[12px] text-slate">
            {t.dss.showing.replace('{shown}', formatCount(rows.length)).replace('{total}', formatCount(data.rows.length))}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
                <th scope="col" className="border-b border-line px-2.5 py-2 text-right">{t.dss.colRank}</th>
                <th scope="col" className="border-b border-line px-2.5 py-2 text-left">{t.dss.colSubdistrict}</th>
                <th scope="col" className="border-b border-line px-2.5 py-2 text-right">{t.dss.colPeople}</th>
                <th scope="col" className="border-b border-line px-2.5 py-2 text-right">{t.dss.colAccess}</th>
                <th scope="col" className="border-b border-line px-2.5 py-2 text-right">{t.dss.colShare}</th>
                <th scope="col" className="border-b border-line px-2.5 py-2 text-right">{t.dss.colRankByAccess}</th>
                <th scope="col" className="border-b border-line px-2.5 py-2 text-left">{t.dss.colLabel}</th>
                <th scope="col" className="border-b border-line px-2.5 py-2 text-left">{t.dss.colAdvice}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const href = `/dss/subdistrict/${row.subdistrict_code}`
                const name = subdistrictName(row, language)
                return (
                  <tr
                    key={row.subdistrict_code}
                    data-code={row.subdistrict_code}
                    onClick={() => navigate(href)}
                    className="cursor-pointer border-b border-line/60 hover:bg-green-50/60"
                  >
                    <td className="px-2.5 py-2 text-right font-semibold text-ink tabular-nums">{row.rank}</td>
                    <td className="px-2.5 py-2">
                      <Link to={href} aria-label={t.dss.openRow.replace('{name}', name)} className="font-semibold text-ink hover:text-green-700" onClick={(event) => event.stopPropagation()}>
                        {name}
                      </Link>{' '}
                      <span className="text-slate">({districtName(row, language)})</span>
                    </td>
                    <td className="px-2.5 py-2 text-right font-semibold text-ink tabular-nums">{formatCount(Math.round(row.people_without_access))}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{formatPct(row.access_pct, PCT_DECIMALS.access_pct)}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{formatPct(row.share_ops_pct, PCT_DECIMALS.share_ops_pct)}</td>
                    <td className="px-2.5 py-2 text-right text-slate tabular-nums">{row.rank_by_access_pct}</td>
                    <td className="px-2.5 py-2">
                      <LabelChip label={row.label} />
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
