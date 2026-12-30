import { Link, useParams } from 'react-router-dom'
import { Card } from '../components/ui/Card'
import { DssInfo, LabelChip, PeopleWithoutAccessDefinition } from '../components/dss/DssParts'
import { adviceText } from '../components/dss/dssText'
import { SubdistrictLabelCounts } from '../components/dss/DistrictViews'
import { DistrictGapSection, DistrictRecommendationsSection, DistrictSubdistrictsTable } from '../components/dss/DistrictSections'
import { SubdistrictTargets } from '../components/dss/Targets'
import { ChangeBlock } from '../components/dss/Change'
import { useDssPriority } from '../data/dss'
import { districtRowName, useDistrictPriority } from '../data/dssDistrict'
import { formatCount } from '../data/opsCounts'
import { useSessionEndedOn401 } from '../data/useSessionEndedOn401'
import { formatYear } from '../i18n/formatYear'
import { useLanguage } from '../i18n/LanguageContext'
import { formatPct, PCT_DECIMALS } from '../lib/format'
import { useYear } from '../state/YearContext'

/**
 * /dss/district/:code — every DSS function for one of the 50 districts:
 * priority rank and label (with its sub-districts' labels), what changed since
 * last year (alert at 1,000 people), the walking-distance grid (dissolved by
 * class), the district's top 5 sites (2025), the gap to the access target with
 * the path through those sites, and its sub-districts, each linking to its page.
 */
export function DssDistrictPage() {
  const { code = '' } = useParams()
  const { t, language } = useLanguage()
  const { year } = useYear()
  const districts = useDistrictPriority(year)
  const subdistricts = useDssPriority(year)
  useSessionEndedOn401(districts.status === 'error' ? districts.error : subdistricts.status === 'error' ? subdistricts.error : null)
  const yearText = formatYear(year, language)

  const back = (
    <Link to="/dss?level=district" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-green-700">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="15 6 9 12 15 18" />
      </svg>
      {t.dss.detailBackDistricts}
    </Link>
  )

  if (districts.status !== 'ready' || subdistricts.status !== 'ready') {
    const failed = districts.status === 'error' || subdistricts.status === 'error'
    return (
      <div className="flex-1 overflow-auto p-10">
        {back}
        <p role={failed ? 'alert' : 'status'} className="text-[13px] text-slate">
          {failed ? t.dss.loadError : t.dss.loading}
        </p>
      </div>
    )
  }

  const row = districts.data.rows.find((r) => r.district_code === code)
  if (!row) {
    return (
      <div className="flex-1 overflow-auto p-10">
        {back}
        <p role="status" className="text-[13px] text-slate">
          {t.dss.districtNotFound.replace('{code}', code).replace('{year}', yearText)}
        </p>
      </div>
    )
  }

  const name = districtRowName(row, language)
  const total = formatCount(districts.data.rows.length)
  const medianText = formatPct(districts.data.criteria.median_share_ops_pct, PCT_DECIMALS.share_ops_pct)
  const figures: [string, string][] = [
    [t.dss.colRank, t.dss.rankOf.replace('{rank}', String(row.rank)).replace('{total}', total)],
    [t.dss.colRankByAccess, t.dss.rankOf.replace('{rank}', String(row.rank_by_access_pct)).replace('{total}', total)],
    [t.dss.colPeople, formatCount(Math.round(row.people_without_access))],
    [t.dashboard.kpi.tileTotalPopulation, formatCount(Math.round(row.total_population))],
    [t.dss.colAccess, formatPct(row.access_pct, PCT_DECIMALS.access_pct)],
    [t.dss.colShare, formatPct(row.share_ops_pct, PCT_DECIMALS.share_ops_pct)],
  ]
  const ownSubdistricts = subdistricts.data.rows.filter((r) => r.district_code === code)

  return (
    <div className="flex-1 overflow-auto p-10" data-district-page={code}>
      {back}
      <h1 className="text-2xl font-bold text-ink">{name}</h1>
      <p className="mt-1.5 text-[13.5px] text-slate">{t.dss.districtDetailSubtitle.replace('{count}', String(row.subdistrict_count)).replace('{year}', yearText)}</p>

      <div className="mt-6 grid grid-cols-3 gap-4">
        {figures.map(([label, value]) => (
          <div key={label} className="rounded-[14px] border border-line bg-card p-4">
            <p className="text-[12px] font-semibold text-slate">{label}</p>
            <p className="mt-1.5 text-[20px] font-bold text-ink tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <PeopleWithoutAccessDefinition className="mt-2" />

      <Card
        className="mt-6"
        title={t.dss.districtLabelCard}
        info={<DssInfo name={t.dss.infoCriteriaName} answers={t.dss.infoDistrictCriteriaAnswers.replace('{median}', medianText).replace('{year}', yearText)} decides={t.dss.infoDistrictCriteriaDecides} />}
      >
        <div className="flex flex-wrap items-center gap-3" data-district-label>
          <LabelChip label={row.label} />
          <span className="text-[13px] text-ink">{adviceText(row.label, t)}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px] text-slate">
          <span>{t.dss.colSubdistrictLabels}:</span>
          <SubdistrictLabelCounts counts={row.subdistrict_labels} />
        </div>
      </Card>

      <ChangeBlock year={year} code={code} />
      <DistrictGapSection year={year} code={code} name={name} />
      <DistrictRecommendationsSection year={year} code={code} name={name} />
      <SubdistrictTargets year={year} code={code} name={name} />
      <DistrictSubdistrictsTable rows={ownSubdistricts} districtName={name} total={subdistricts.data.rows.length} />
    </div>
  )
}
