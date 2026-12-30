import { Link, useNavigate } from 'react-router-dom'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { ChangeVerdict, DssInfo, PeopleWithoutAccessDefinition } from './DssParts'
import { causeSentence, formatPoints, formatSignedPeople } from './changeText'
import { changeDistrictName, changeSubdistrictName, displaySplit, useDssAlerts, useDssChange, type AlertsResponse, type ChangeResponse } from '../../data/dssChange'
import { formatCount } from '../../data/opsCounts'
import { useSessionEndedOn401 } from '../../data/useSessionEndedOn401'
import { formatYear } from '../../i18n/formatYear'
import { useLanguage } from '../../i18n/LanguageContext'
import { formatPct, PCT_DECIMALS } from '../../lib/format'

function LoadState({ status, retry, loading, error }: { status: string; retry: () => void; loading: string; error: string }) {
  const { t } = useLanguage()
  return status === 'error' ? (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-[13px] text-red-700">
      <p className="font-semibold">{error}</p>
      <Button className="mt-3" variant="secondary" onClick={retry}>
        {t.common.retry}
      </Button>
    </div>
  ) : (
    <p role="status" className="text-[13px] text-slate">
      {loading}
    </p>
  )
}

/** /dss "Increase in people without access": the year's alerts, largest increase first (sub-districts >= 500, or districts >= 1,000). */
export function AlertsTab({ year, level = 'subdistrict' }: { year: number; level?: 'subdistrict' | 'district' }) {
  const { t } = useLanguage()
  const state = useDssAlerts(year, level)
  useSessionEndedOn401(state.status === 'error' ? state.error : null)
  if (state.status !== 'ready')
    return (
      <div className="mt-6">
        <LoadState status={state.status} retry={state.retry} loading={t.dss.alLoading} error={t.dss.alLoadError} />
      </div>
    )
  return <AlertsView data={state.data} />
}

export function AlertsView({ data }: { data: AlertsResponse }) {
  const { t, language } = useLanguage()
  const navigate = useNavigate()
  const district = data.level === 'district'
  const yearText = formatYear(data.year, language)
  const prevText = data.previous_year === null ? '' : formatYear(data.previous_year, language)
  const threshold = formatCount(data.threshold_people)
  const th = 'border-b border-line px-2.5 py-2'
  return (
    <Card
      className="mt-6"
      title={(district ? t.dss.alTitleDistrict : t.dss.alTitle).replace('{threshold}', threshold)}
      subtitle={data.previous_year === null ? undefined : t.dss.alSubtitle.replace('{prev}', prevText).replace('{year}', yearText)}
      definition={<PeopleWithoutAccessDefinition />}
      info={
        <DssInfo
          name={t.dss.alInfoName}
          answers={`${t.dss.definitionPeopleWithout} ${t.dss.alInfoAnswers.replace('{threshold}', threshold).replace('{prev}', prevText || '—').replace('{year}', yearText)}`}
          decides={district ? t.dss.alInfoDistrictDecides : t.dss.alInfoDecides}
        />
      }
    >
      {data.previous_year === null ? (
        <p className="rounded-lg border border-dashed border-line-2 p-4 text-[13px] text-slate" data-alerts-empty="first-year">
          {t.dss.alNoPrevious.replace('{year}', yearText)}
        </p>
      ) : data.alerts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-2 p-4 text-[13px] text-slate" data-alerts-empty="none">
          {(district ? t.dss.alEmptyDistrict : t.dss.alEmpty).replace('{threshold}', threshold).replace('{year}', yearText)}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]" data-alerts-table>
            <thead>
              <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
                <th scope="col" className={`${th} text-right`}>{t.dss.colRank}</th>
                <th scope="col" className={`${th} text-left`}>{district ? t.dss.colDistrict : t.dss.colSubdistrict}</th>
                <th scope="col" className={`${th} text-right`}>{t.dss.alColRise}</th>
                <th scope="col" className={`${th} text-right`}>{t.dss.alColPeople}</th>
                <th scope="col" className={`${th} text-right`}>{t.dss.colAccess}</th>
                <th scope="col" className={`${th} text-left`}>{t.dss.alColCause}</th>
              </tr>
            </thead>
            <tbody>
              {data.alerts.map((row, i) => {
                const href = district ? `/dss/district/${row.district_code}` : `/dss/subdistrict/${row.subdistrict_code}`
                const name = changeSubdistrictName(row, language)
                return (
                  <tr key={row.subdistrict_code} data-code={row.subdistrict_code} onClick={() => navigate(href)} className="cursor-pointer border-b border-line/60 align-top hover:bg-green-50/60">
                    <td className="px-2.5 py-2 text-right text-slate tabular-nums">{i + 1}</td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <Link to={href} aria-label={t.dss.openRow.replace('{name}', name)} className="font-semibold text-ink hover:text-green-700" onClick={(event) => event.stopPropagation()}>
                        {name}
                      </Link>
                      {!district && <span className="text-slate"> ({changeDistrictName(row, language)})</span>}
                    </td>
                    <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums" data-rise>
                      <span className="font-semibold text-ink">{formatSignedPeople(row.rise)}</span>
                      <ChangeVerdict change={row.rise} />
                    </td>
                    <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums">
                      {formatCount(Math.round(row.people_without_prev))} <span className="text-mist">→</span> {formatCount(Math.round(row.people_without_now))}
                    </td>
                    <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums">
                      {formatPct(row.access_prev, PCT_DECIMALS.access_pct)} <span className="text-mist">→</span> {formatPct(row.access_now, PCT_DECIMALS.access_pct)}
                    </td>
                    <td className="px-2.5 py-2 text-[12.5px] text-slate" data-cause>
                      {causeSentence(row, t)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/** /dss/subdistrict/:code: "What changed since last year" for the selected year. */
export function ChangeBlock({ year, code }: { year: number; code: string }) {
  const { t } = useLanguage()
  const state = useDssChange(year, code)
  useSessionEndedOn401(state.status === 'error' ? state.error : null)
  if (state.status !== 'ready')
    return (
      <Card className="mt-6" title={t.dss.chTitle}>
        <LoadState status={state.status} retry={state.retry} loading={t.dss.chLoading} error={t.dss.chLoadError} />
      </Card>
    )
  return <ChangeView data={state.data} />
}

export function ChangeView({ data }: { data: ChangeResponse }) {
  const { t, language } = useLanguage()
  const yearText = formatYear(data.year, language)
  const prevText = data.previous_year === null ? '' : formatYear(data.previous_year, language)
  const c = data.change
  const info = <DssInfo name={t.dss.chInfoName} answers={t.dss.chInfoAnswers.replace('{prev}', prevText || '—').replace('{year}', yearText)} decides={t.dss.chInfoDecides} />
  if (!c)
    return (
      <Card className="mt-6" title={t.dss.chTitle} info={info}>
        <p className="text-[13px] text-slate" data-change-empty>
          {t.dss.chNoPrevious.replace('{year}', formatYear(data.year + 1, language))}
        </p>
      </Card>
    )
  const split = displaySplit(c)
  const rows: [string, number, number, string][] = [
    [t.dss.chRowOps, split.opsPoints, split.opsPeople, 'ops'],
    [t.dss.chRowPopulation, split.populationPoints, split.populationPeople, 'population'],
  ]
  const td = 'px-2.5 py-2 text-right tabular-nums'
  return (
    <Card className="mt-6" title={t.dss.chTitle} subtitle={t.dss.chSubtitle.replace('{prev}', prevText).replace('{year}', yearText)} info={info}>
      {c.alert && (
        <div className="mb-4 rounded-lg border border-line-2 bg-bg p-3 text-[13px]" data-change-alert>
          <span className="mr-1 font-semibold text-ink">{t.dss.chAlertLabel}</span>
          <ChangeVerdict change={c.rise} />
          <span className="ml-2 text-ink">{causeSentence(c, t)}</span>
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-[12.5px] text-slate">
        <span>
          {t.dss.chAccessFromTo.replace('{from}', formatPct(c.access_prev, PCT_DECIMALS.access_pct)).replace('{to}', formatPct(c.access_now, PCT_DECIMALS.access_pct))}
        </span>
        <span>
          {t.dss.chPeopleFromTo.replace('{from}', formatCount(Math.round(c.people_without_prev))).replace('{to}', formatCount(Math.round(c.people_without_now)))}
          <ChangeVerdict change={split.totalPeople} />
        </span>
      </div>
      <table className="w-full max-w-[720px] border-collapse text-[13px]" data-change-table>
        <thead>
          <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
            <th scope="col" className="border-b border-line px-2.5 py-2 text-left">{t.dss.chColPart}</th>
            <th scope="col" className="border-b border-line px-2.5 py-2 text-right">{t.dss.chColPoints}</th>
            <th scope="col" className="border-b border-line px-2.5 py-2 text-right">{t.dss.chColPeople}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, points, people, key]) => (
            <tr key={key} className="border-b border-line/60" data-change-row={key}>
              <td className="px-2.5 py-2 text-ink">{label}</td>
              <td className={td}>{formatPoints(points)}</td>
              <td className={td}>
                {formatSignedPeople(people)}
                <ChangeVerdict change={people} />
              </td>
            </tr>
          ))}
          <tr data-change-row="total" className="font-semibold text-ink">
            <td className="px-2.5 py-2">{t.dss.chRowTotal}</td>
            <td className={td}>{formatPoints(split.totalPoints)}</td>
            <td className={td}>
              {formatSignedPeople(split.totalPeople)}
              <ChangeVerdict change={split.totalPeople} />
            </td>
          </tr>
        </tbody>
      </table>
      {data.unknown_opening_year_note && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[12.5px] text-amber-900" data-change-note>
          {t.dss.chNote2022.replaceAll('{year}', yearText)}
        </p>
      )}
    </Card>
  )
}
