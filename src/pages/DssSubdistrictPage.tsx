import { Link, useParams } from 'react-router-dom'
import { Card } from '../components/ui/Card'
import { DssInfo, LabelChip, PeopleWithoutAccessDefinition } from '../components/dss/DssParts'
import { adviceText, formatP75 } from '../components/dss/dssText'
import { GapGridMap } from '../components/dss/GapGridMap'
import { GapLegend } from '../components/dss/GapLegend'
import { SubdistrictRecommendations } from '../components/dss/RecommendSections'
import { SubdistrictTargets } from '../components/dss/Targets'
import { ChangeBlock } from '../components/dss/Change'
import { Button } from '../components/ui/Button'
import { useGapGrid } from '../data/dssGap'
import { districtName, subdistrictName, useDssPriority } from '../data/dss'
import { formatCount } from '../data/opsCounts'
import { useSessionEndedOn401 } from '../data/useSessionEndedOn401'
import { formatYear } from '../i18n/formatYear'
import { useLanguage } from '../i18n/LanguageContext'
import { formatPct, PCT_DECIMALS } from '../lib/format'
import { useYear } from '../state/YearContext'

/** /dss/subdistrict/:code — the sub-district's priority numbers (function 1) and its walking-distance gap grid (function 2) and its recommended sites for new open public space (function 3, 2025) its gap to targets (function 4) and what changed since last year (function 5). */
export function DssSubdistrictPage() {
  const { code = '' } = useParams()
  const { t, language } = useLanguage()
  const { year } = useYear()
  const state = useDssPriority(year)
  useSessionEndedOn401(state.status === 'error' ? state.error : null)
  const yearText = formatYear(year, language)

  const back = (
    <Link to="/dss" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-green-700">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="15 6 9 12 15 18" />
      </svg>
      {t.dss.detailBack}
    </Link>
  )

  if (state.status !== 'ready') {
    return (
      <div className="flex-1 overflow-auto p-10">
        {back}
        <p role={state.status === 'error' ? 'alert' : 'status'} className="text-[13px] text-slate">
          {state.status === 'error' ? t.dss.loadError : t.dss.loading}
        </p>
      </div>
    )
  }

  const row = state.data.rows.find((r) => r.subdistrict_code === code)
  if (!row) {
    return (
      <div className="flex-1 overflow-auto p-10">
        {back}
        <p role="status" className="text-[13px] text-slate">
          {t.dss.detailNotFound.replace('{code}', code).replace('{year}', yearText)}
        </p>
      </div>
    )
  }

  const total = formatCount(state.data.rows.length)
  const figures: [string, string][] = [
    [t.dss.colRank, t.dss.rankOf.replace('{rank}', String(row.rank)).replace('{total}', total)],
    [t.dss.colRankByAccess, t.dss.rankOf.replace('{rank}', String(row.rank_by_access_pct)).replace('{total}', total)],
    [t.dss.colPeople, formatCount(Math.round(row.people_without_access))],
    [t.dashboard.kpi.tileTotalPopulation, formatCount(Math.round(row.total_population))],
    [t.dss.colAccess, formatPct(row.access_pct, PCT_DECIMALS.access_pct)],
    [t.dss.colShare, formatPct(row.share_ops_pct, PCT_DECIMALS.share_ops_pct)],
  ]

  return (
    <div className="flex-1 overflow-auto p-10">
      {back}
      <h1 className="text-2xl font-bold text-ink">{subdistrictName(row, language)}</h1>
      <p className="mt-1.5 text-[13.5px] text-slate">
        {t.dss.detailSubtitle.replace('{district}', districtName(row, language)).replace('{year}', yearText)} ·{' '}
        <Link to={`/dss/district/${row.district_code}`} className="font-semibold text-green-700 hover:underline" data-district-link>
          {t.dss.openDistrict.replace('{name}', districtName(row, language))}
        </Link>
      </p>

      <div className="mt-6 grid grid-cols-3 gap-4">
        {figures.map(([name, value]) => (
          <div key={name} className="rounded-[14px] border border-line bg-card p-4">
            <p className="text-[12px] font-semibold text-slate">{name}</p>
            <p className="mt-1.5 text-[20px] font-bold text-ink tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <PeopleWithoutAccessDefinition className="mt-2" />

      <Card className="mt-6" title={t.dss.colLabel}>
        <div className="flex flex-wrap items-center gap-3">
          <LabelChip label={row.label} />
          <span className="text-[13px] text-ink">{adviceText(row.label, t)}</span>
        </div>
        <p className="mt-4 rounded-lg border border-dashed border-line-2 p-3 text-[12.5px] text-slate">{t.dss.detailComingSoon}</p>
      </Card>

      <ChangeBlock year={year} code={row.subdistrict_code} />
      <GapGridSection year={year} code={row.subdistrict_code} name={subdistrictName(row, language)} />
      <SubdistrictRecommendations code={row.subdistrict_code} name={subdistrictName(row, language)} />
      <SubdistrictTargets year={year} code={row.subdistrict_code} name={subdistrictName(row, language)} />
    </div>
  )
}

function GapGridSection({ year, code, name }: { year: number; code: string; name: string }) {
  const { t, language } = useLanguage()
  const state = useGapGrid(year, code)
  useSessionEndedOn401(state.status === 'error' ? state.error : null)
  const yearText = formatYear(year, language)
  const p75 = state.status === 'ready' ? formatP75(state.data.threshold.p75_population) : '…'
  return (
    <Card
      className="mt-6"
      title={t.dss.gapTitle}
      subtitle={t.dss.gapSubtitle.replace('{year}', yearText)}
      info={
        <DssInfo
          name={t.dss.gapInfoName}
          answers={t.dss.gapInfoAnswers.replace('{year}', yearText)}
          decides={t.dss.gapInfoDecides.replace('{p75}', p75).replace('{year}', yearText)}
        />
      }
    >
      {state.status === 'ready' ? (
        <div className="flex gap-6">
          <div className="min-w-0 flex-1">
            <GapGridMap data={state.data} name={name} />
          </div>
          <div className="w-72 flex-none">
            <GapLegend data={state.data} />
          </div>
        </div>
      ) : state.status === 'error' ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-[13px] text-red-700">
          <p className="font-semibold">{t.dss.gapLoadError}</p>
          <Button className="mt-3" variant="secondary" onClick={state.retry}>
            {t.common.retry}
          </Button>
        </div>
      ) : (
        <p role="status" className="text-[13px] text-slate">
          {t.dss.gapLoading}
        </p>
      )}
    </Card>
  )
}
