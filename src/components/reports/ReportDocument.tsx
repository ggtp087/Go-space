import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AccessibilityRangeLegend } from '../dashboard/AccessibilityRangeLegend'
import { causeSentence, formatPoints, formatSignedPeople } from '../dss/changeText'
import { ChangeVerdict } from '../dss/DssParts'
import { formatSqmPerPerson, formatTarget, gapClassLabel, labelText, targetPathSteps, targetPathSummary } from '../dss/dssText'
import { ReportMap } from './ReportMap'
import { reportAreaPolygons, reportBbox } from './reportGeometry'
import { formatGeneratedDate, reportAreaName, reportPageCss } from './reportText'
import { getOpsTypeColor, mapStyle } from '../../config/mapStyle'
import { opsTypeValues } from '../../config/opsTypes'
import { useDssPriority, type DssPriorityRow } from '../../data/dss'
import { useDistrictPriority, useDistrictRecommendations, type DistrictRecommendationsResponse } from '../../data/dssDistrict'
import { subdistrictLabelCountsText } from './reportText'
import { changeSubdistrictName, displaySplit, useDssAlerts, type AccessChange } from '../../data/dssChange'
import { RECOMMEND_YEAR, siteSubdistrictName, siteDistrictName, useRecommendations, type RecommendedSite } from '../../data/dssRecommend'
import { DEFAULT_TARGET_PCT, useDssTargets, type TargetsResponse } from '../../data/dssTargets'
import { getEquationInputs } from '../../data/equationInputs'
import { kpiDelta, type KpiDeltaKind } from '../../data/kpiDelta'
import { formatKpiValue, KPI_GROUPS, kpiGroupLabel, kpiHeading, type KpiId } from '../../data/kpiMetrics'
import { formatCount } from '../../data/opsCounts'
import { BANGKOK_AREA_ID, getAreaMeta, getAreaRow, getAreaRowsForYear } from '../../data/results'
import { hasRecommendations, reportSections, useReportAggregates, useReportMapData, type ReportAggregates, type ReportParams, type ReportSectionId } from '../../data/reports'
import type { Year } from '../../data/years'
import { formatYear } from '../../i18n/formatYear'
import { useLanguage } from '../../i18n/LanguageContext'
import { formatPct, PCT_DECIMALS } from '../../lib/format'

// The A4 report (/reports/print, and the /reports preview). Every figure uses
// the app's own formatters; print rules are in report.css and reportPageCss.
// When every figure, the map and the fonts are ready it sets
// <html data-report-ready="true"> (or data-report-error), which the server's
// PDF renderer waits for.

const DELTA_KIND: Record<Exclude<KpiId, 'totalArea'>, { kind: KpiDeltaKind; decimals?: number }> = {
  opsArea: { kind: 'area' },
  opsShare: { kind: 'pp', decimals: PCT_DECIMALS.share_ops_pct },
  spaces: { kind: 'places' },
  totalPopulation: { kind: 'people' },
  covered: { kind: 'people' },
  notCovered: { kind: 'people' },
  accessibility: { kind: 'pp', decimals: PCT_DECIMALS.access_pct },
}

function Section({ id, title, children }: { id: ReportSectionId; title: string; children: ReactNode }) {
  return (
    <section className="report-section" data-report-section={id}>
      <h2>{title}</h2>
      {children}
    </section>
  )
}

/** numeric: right-aligned columns; nowrap: columns kept on one line (area names), the others wrap. */
function Table({ head, rows, numeric = [], nowrap = [], className = '' }: { head: string[]; rows: ReactNode[][]; numeric?: number[]; nowrap?: number[]; className?: string }) {
  const cls = (i: number) => [numeric.includes(i) ? 'num' : '', nowrap.includes(i) ? 'nowrap' : ''].filter(Boolean).join(' ') || undefined
  return (
    <table className={`report-table ${className}`}>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={i} className={cls(i)}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, i) => (
              <td key={i} className={cls(i)}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function KeyFigures({ areaId, year, previousYear }: { areaId: string; year: Year; previousYear: Year | null }) {
  const { t, language } = useLanguage()
  const row = getAreaRow(areaId, year, language)
  const before = previousYear === null ? undefined : getAreaRow(areaId, previousYear, language)
  if (!row) return null
  const now = getEquationInputs(row)
  const prev = before ? getEquationInputs(before) : null
  const raw: Record<KpiId, (i: ReturnType<typeof getEquationInputs>) => number> = {
    totalArea: (i) => i.totalAreaSqm,
    opsArea: (i) => i.opsAreaSqm,
    opsShare: (i) => i.sharePct,
    spaces: (i) => i.opsCount,
    totalPopulation: (i) => i.totalPopulation,
    covered: (i) => i.withAccess,
    notCovered: (i) => i.withoutAccess,
    accessibility: (i) => i.accessPct,
  }
  return (
    <>
      {KPI_GROUPS.map((group) => (
        <div key={group.id} className="report-kpi-group">
          <p className="report-kpi-group-label">{kpiGroupLabel(group.id, t)}</p>
          <div className="report-kpis">
            {group.kpis.map((id) => {
              let delta: string | null = null
              if (id !== 'totalArea') {
                if (!prev || previousYear === null) delta = t.dashboard.trend.firstYearOfData
                else {
                  const d = kpiDelta(DELTA_KIND[id].kind, raw[id](now), raw[id](prev), previousYear, t, language, DELTA_KIND[id].decimals)
                  delta = d.arrow === '–' ? d.text : `${d.arrow} ${d.text}`
                }
              }
              return (
                <div key={id} className="report-kpi" data-kpi={id}>
                  <p className="report-kpi-heading">{kpiHeading(id, t)}</p>
                  <p className="report-kpi-value">{formatKpiValue(now, id, language)}</p>
                  {delta && <p className="report-kpi-delta">{delta}</p>}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {previousYear !== null && <p className="report-note">{t.reports.keyFiguresNote.replace('{prev}', formatYear(previousYear, language))}</p>}
    </>
  )
}

function MapLegend({ scope }: { scope: ReportParams['scope'] }) {
  const { t } = useLanguage()
  if (scope === 'bangkok') return <AccessibilityRangeLegend title={t.dashboard.kpi.accessibilityHeading} note={t.map.legendIntervalsNote} className="mt-2" />
  return (
    <div className="report-legend">
      <span>
        <i style={{ background: mapStyle.serviceArea.fillColor, opacity: 0.4 }} /> {t.reports.mapLegendServiceArea}
      </span>
      <span>
        <i className="line" /> {t.reports.mapLegendArea}
      </span>
      {scope === 'district' && (
        <span>
          <i className="line dashed" /> {t.reports.mapLegendSubdistricts}
        </span>
      )}
      <span>{t.reports.mapLegendOps}:</span>
      {opsTypeValues.map((type) => (
        <span key={type}>
          <i className="dot" style={{ background: getOpsTypeColor(type) }} /> {t.map.opsTypes[type]}
        </span>
      ))}
    </div>
  )
}

/** The 8 indicators side by side for the area and its parent levels. */
function Comparison({ ids, year }: { ids: string[]; year: Year }) {
  const { t, language } = useLanguage()
  const rows = ids.map((id) => getAreaRow(id, year, language)).filter((r) => r !== undefined)
  const inputs = rows.map(getEquationInputs)
  const kpis = KPI_GROUPS.flatMap((g) => g.kpis)
  return (
    <Table
      className="keep"
      head={[t.reports.compareIndicator, ...rows.map((r) => (r.id === BANGKOK_AREA_ID ? t.reports.areaBangkok : r.name))]}
      numeric={rows.map((_, i) => i + 1)}
      rows={kpis.map((id) => [kpiHeading(id, t), ...inputs.map((i) => formatKpiValue(i, id, language))])}
    />
  )
}

function DistrictExtremes({ year }: { year: Year }) {
  const { t, language } = useLanguage()
  const sorted = getAreaRowsForYear('district', year, language).sort((a, b) => b.access_pct - a.access_pct)
  const row = (r: (typeof sorted)[number]) => [r.name, formatPct(r.access_pct, PCT_DECIMALS.access_pct), formatCount(Math.round(r.total_population - r.population_with_access))]
  const head = [t.reports.formDistrict, t.dss.colAccess, t.dss.colPeople]
  return (
    <>
      <p className="report-subhead">{t.reports.compareTopBottom.replace('{year}', formatYear(year, language))}</p>
      <div className="report-two-col keep">
        <div>
          <p className="report-caption">{t.reports.compareHighest}</p>
          <Table head={head} numeric={[1, 2]} nowrap={[0]} rows={sorted.slice(0, 5).map(row)} />
        </div>
        <div>
          <p className="report-caption">{t.reports.compareLowest}</p>
          <Table head={head} numeric={[1, 2]} nowrap={[0]} rows={sorted.slice(-5).reverse().map(row)} />
        </div>
      </div>
    </>
  )
}

function GapSection({ agg }: { agg: ReportAggregates }) {
  const { t, language } = useLanguage()
  return (
    <>
      <p className="report-note">{t.dss.gapSubtitle.replace('{year}', formatYear(agg.year, language))}</p>
      <Table
        className="keep"
        head={[t.reports.gapColClass, t.reports.gapColPeople, t.reports.gapColCritical]}
        numeric={[1, 2]}
        rows={[
          ...agg.gap.classes.map((c) => [gapClassLabel(c.class, t), formatCount(Math.round(c.population)), c.class >= 4 ? formatCount(Math.round(c.critical_population)) : '—']),
          [<strong key="t">{t.reports.gapTotal}</strong>, <strong key="p">{formatCount(Math.round(agg.gap.people_outside))}</strong>, <strong key="c">{formatCount(Math.round(agg.gap.critical_population))}</strong>],
        ]}
      />
    </>
  )
}

function TargetSection({ data, scope }: { data: TargetsResponse; scope: ReportParams['scope'] }) {
  const { t } = useLanguage()
  const m = data.totals
  const lines = [
    t.dss.tgAccessNow.replace('{access}', formatPct(m.access_pct, PCT_DECIMALS.access_pct)).replace('{target}', formatTarget(m.target_pct)),
    m.people_needed > 0
      ? `${t.dss.tgGapPoints.replace('{points}', formatPoints(m.gap_pct_points).replace('+', ''))} · ${t.dss.tgPeopleNeeded.replace('{count}', formatCount(Math.ceil(m.people_needed)))}`
      : t.dss.tgTargetMet,
    `${t.dss.tg800Title}: ${formatPct(m.access_800m_pct, PCT_DECIMALS.access_pct)} (${t.dss.tg800People.replace('{count}', formatCount(Math.round(m.access_800m_people)))})`,
    `${t.dss.tgAreaTitle}: ${t.dss.tgAreaUnit.replace('{value}', formatSqmPerPerson(m.ops_sqm_per_person))} · ${t.dss.tgAreaTarget.replace('{target}', String(data.green_target_sqm_per_person))}`,
  ]
  const path = data.path
  return (
    <>
      <ul className="report-lines">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {scope !== 'bangkok' && path.available && (
        <div className="report-box keep">
          <p className="report-box-title">{t.dss.tgPathTitle}</p>
          <p>{targetPathSummary(path, data.target_pct, t)}</p>
          {targetPathSteps(path).length > 0 && (
            <p className="report-note">
              {targetPathSteps(path)
                .map((s) =>
                  t.dss.tgPathStep
                    .replace('{rank}', String(s.rank))
                    .replace('{people}', formatCount(Math.round(s.people_gained)))
                    .replace('{pct}', formatPct(s.subdistrict_access_after, PCT_DECIMALS.access_pct)),
                )
                .join(' · ')}
            </p>
          )}
        </div>
      )}
      <p className="report-note">{t.dss.tgAreaNote}</p>
      <p className="report-note">{t.dss.tgAreaCitation}</p>
    </>
  )
}

function SiteTable({ sites, showArea }: { sites: RecommendedSite[]; showArea: boolean }) {
  const { t, language } = useLanguage()
  const pct = (v: number) => formatPct(v, PCT_DECIMALS.access_pct)
  return (
    <Table
      head={[t.dss.recColRank, ...(showArea ? [t.dss.colSubdistrict] : []), t.dss.recColPeople, t.dss.recColAccess, t.dss.recColBangkok]}
      numeric={showArea ? [0, 2, 3, 4] : [0, 1, 2, 3]}
      nowrap={showArea ? [1] : []}
      rows={sites.map((s) => [
        String(s.rank),
        ...(showArea ? [`${siteSubdistrictName(s, language)} (${siteDistrictName(s, language)})`] : []),
        t.dss.recPeopleGained.replace('{count}', formatCount(Math.round(s.people_gained))),
        `${pct(s.subdistrict_access_before)} → ${pct(s.subdistrict_access_after)}`,
        `${pct(s.bangkok_access_before)} → ${pct(s.bangkok_access_after)}`,
      ])}
    />
  )
}

function SitesSection({ params, sites, districtSites }: { params: ReportParams; sites: RecommendedSite[] | null; districtSites: DistrictRecommendationsResponse | null }) {
  const { t, language } = useLanguage()
  if (!hasRecommendations(params.year) || (!sites && !districtSites))
    return (
      <p className="report-note" data-sites-only-year>
        {t.reports.sitesOnlyYear.replace('{year}', formatYear(RECOMMEND_YEAR, language)).replace('{reportYear}', formatYear(params.year, language))}
      </p>
    )
  const notes = (
    <p className="report-note">
      {t.dss.recNote} · {t.dss.recCumulative}
    </p>
  )
  if (params.scope === 'district' && districtSites) {
    const pct = (v: number) => formatPct(v, PCT_DECIMALS.access_pct)
    return districtSites.sites.length === 0 ? (
      <p className="report-note">{t.dss.recNoCritical}</p>
    ) : (
      <>
        <p className="report-subhead">{t.reports.sitesDistrictTop}</p>
        <Table
          head={[t.dss.recColRank, t.reports.formSubdistrict, t.dss.recColPeopleDistrict, t.dss.recColPeopleAll, t.dss.recColDistrictAccess]}
          numeric={[0, 2, 3, 4]}
          nowrap={[1]}
          className="keep"
          rows={districtSites.sites.map((s) => [
            String(s.rank),
            language === 'th' ? s.subdistrict.name_th : s.subdistrict.name_en,
            t.dss.recPeopleGained.replace('{count}', formatCount(Math.round(s.people_gained_district))),
            formatCount(Math.round(s.people_gained)),
            `${pct(s.district_access_before)} → ${pct(s.district_access_after)}`,
          ])}
        />
        {notes}
      </>
    )
  }
  if (!sites) return null
  if (params.scope === 'subdistrict')
    return sites.length === 0 ? (
      <p className="report-note">{t.dss.recNoCritical}</p>
    ) : (
      <>
        <SiteTable sites={sites} showArea={false} />
        {notes}
      </>
    )
  return (
    <>
      <SiteTable sites={sites} showArea />
      {notes}
    </>
  )
}

function ChangeSection({ agg }: { agg: ReportAggregates }) {
  const { t, language } = useLanguage()
  const c = agg.change
  const yearText = formatYear(agg.year, language)
  if (!c) return <p className="report-note">{t.dss.chNoPrevious.replace('{year}', formatYear(agg.year + 1, language))}</p>
  const split = displaySplit(c)
  return (
    <>
      <p className="report-note">{t.dss.chSubtitle.replace('{prev}', formatYear(agg.previous_year ?? agg.year - 1, language)).replace('{year}', yearText)}</p>
      {agg.area.level === 'district' && !c.alert && (
        <p className="report-note" data-report-no-alert>
          {t.reports.alertDistrictNone.replace('{threshold}', formatCount(agg.threshold_people)).replace('{year}', yearText)}
        </p>
      )}
      {c.alert && (
        <p className="report-alert" data-report-alert>
          <strong>{t.dss.chAlertLabel}</strong> <ChangeVerdict change={c.rise} variant="report" />: {causeSentence(c, t)}
        </p>
      )}
      <p className="report-note">
        {t.dss.chAccessFromTo.replace('{from}', formatPct(c.access_prev, PCT_DECIMALS.access_pct)).replace('{to}', formatPct(c.access_now, PCT_DECIMALS.access_pct))} ·{' '}
        {t.dss.chPeopleFromTo.replace('{from}', formatCount(Math.round(c.people_without_prev))).replace('{to}', formatCount(Math.round(c.people_without_now)))}{' '}
        <ChangeVerdict change={split.totalPeople} variant="report" />
      </p>
      <Table
        head={[t.dss.chColPart, t.dss.chColPoints, t.dss.chColPeople]}
        numeric={[1, 2]}
        className="report-change keep"
        rows={[
          [t.dss.chRowOps, formatPoints(split.opsPoints), <PeopleChange key="n" change={split.opsPeople} />],
          [t.dss.chRowPopulation, formatPoints(split.populationPoints), <PeopleChange key="n" change={split.populationPeople} />],
          [<strong key="t">{t.dss.chRowTotal}</strong>, <strong key="p">{formatPoints(split.totalPoints)}</strong>, <PeopleChange key="n" change={split.totalPeople} strong />],
        ]}
      />
      {agg.unknown_opening_year_note && <p className="report-note">{t.dss.chNote2022.replaceAll('{year}', yearText)}</p>}
    </>
  )
}

/** A signed change in people without access, in the text colour, with its Worse / Better badge. */
function PeopleChange({ change, strong = false }: { change: number; strong?: boolean }) {
  const number = formatSignedPeople(change)
  return (
    <span className="report-nowrap">
      {strong ? <strong>{number}</strong> : number}
      {change !== 0 && (
        <>
          {' '}
          <ChangeVerdict change={change} variant="report" />
        </>
      )}
    </span>
  )
}

/** The year's sub-district alerts (threshold from the alerts list itself: 500 people), for a district or Bangkok. */
function AlertsSection({ alerts, agg, scope, threshold }: { alerts: AccessChange[]; agg: ReportAggregates; scope: ReportParams['scope']; threshold: number }) {
  const { t, language } = useLanguage()
  const yearText = formatYear(agg.year, language)
  if (agg.previous_year === null) return <p className="report-note">{t.dss.alNoPrevious.replace('{year}', yearText)}</p>
  return (
    <>
      {scope === 'district' && <p className="report-note">{t.reports.alertsInDistrict.replace('{threshold}', formatCount(threshold))}</p>}
      {alerts.length === 0 ? (
        <p className="report-note">{t.reports.alertsNone.replace('{year}', yearText)}</p>
      ) : (
        <Table
          head={[t.dss.colSubdistrict, t.dss.alColRise, t.dss.alColCause]}
          numeric={[1]}
          nowrap={[0]}
          rows={alerts.map((a) => [`${changeSubdistrictName(a, language)} (${language === 'th' ? a.district_name_th : a.district_name_en})`, <PeopleChange key="n" change={a.rise} />, causeSentence(a, t)])}
          className="report-alerts"
        />
      )}
    </>
  )
}

function SubdistrictsTable({ rows, targets, alerts }: { rows: DssPriorityRow[]; targets: TargetsResponse; alerts: AccessChange[] }) {
  const { t, language } = useLanguage()
  const needed = new Map(targets.subdistricts.map((s) => [s.subdistrict_code, s.people_needed]))
  const rise = new Map(alerts.map((a) => [a.subdistrict_code, a.rise]))
  return (
    <Table
      head={[t.reports.formSubdistrict, t.dss.colAccess, t.dss.colPeople, t.dss.colRank, t.dss.colLabel, t.dss.tgColPeopleNeeded, t.reports.colAlert]}
      numeric={[1, 2, 3, 5, 6]}
      nowrap={[0]}
      rows={rows.map((r) => [
        language === 'th' ? r.subdistrict_name_th : r.subdistrict_name_en,
        formatPct(r.access_pct, PCT_DECIMALS.access_pct),
        formatCount(Math.round(r.people_without_access)),
        String(r.rank),
        labelText(r.label ?? 'none', t),
        formatCount(Math.ceil(needed.get(r.subdistrict_code) ?? 0)),
        rise.has(r.subdistrict_code) ? (
          <span key="a" className="report-nowrap">
            {t.reports.alertYes.replace('{rise}', formatCount(rise.get(r.subdistrict_code)!))} <ChangeVerdict change={rise.get(r.subdistrict_code)!} variant="report" />
          </span>
        ) : (
          '—'
        ),
      ])}
    />
  )
}

function TopPriority({ rows }: { rows: DssPriorityRow[] }) {
  const { t, language } = useLanguage()
  return (
    <Table
      head={[t.dss.colRank, t.dss.colSubdistrict, t.dss.colPeople, t.dss.colAccess, t.dss.colLabel]}
      numeric={[0, 2, 3]}
      nowrap={[1]}
      rows={rows.slice(0, 10).map((r) => [
        String(r.rank),
        `${language === 'th' ? r.subdistrict_name_th : r.subdistrict_name_en} (${language === 'th' ? r.district_name_th : r.district_name_en})`,
        formatCount(Math.round(r.people_without_access)),
        formatPct(r.access_pct, PCT_DECIMALS.access_pct),
        labelText(r.label ?? 'none', t),
      ])}
    />
  )
}

function MethodSection() {
  const { t } = useLanguage()
  return (
    <ul className="report-lines report-method">
      <li>{t.common.dataSourceTag}</li>
      <li>{t.reports.methodIndicator}</li>
      <li data-definition="people-without-access">{t.dss.definitionPeopleWithout}</li>
      <li>{t.reports.methodThresholds}</li>
      <li>{t.reports.methodLimits}</li>
    </ul>
  )
}

/** Sets <html data-report-ready / data-report-error> for the PDF renderer; cleared on unmount. */
function useReadySignal(ready: boolean, error: string | null) {
  useEffect(() => {
    const root = document.documentElement
    let cancelled = false
    if (error) root.dataset.reportError = error
    // Fonts first, so the PDF never captures a fallback font (document.fonts is missing in some test DOMs).
    else if (ready) void (document.fonts?.ready ?? Promise.resolve()).then(() => !cancelled && (root.dataset.reportReady = 'true'))
    return () => {
      cancelled = true
      delete root.dataset.reportReady
      delete root.dataset.reportError
    }
  }, [ready, error])
}

export function ReportDocument({ params, generatedAt }: { params: ReportParams; generatedAt: Date }) {
  const { t, language } = useLanguage()
  const { scope, code, year } = params
  const areaId = scope === 'bangkok' ? BANGKOK_AREA_ID : code
  const meta = getAreaMeta(areaId, language)
  const previousYear = getAreaRow(areaId, year - 1, language) ? year - 1 : null
  const polygons = useMemo(() => reportAreaPolygons(scope, code), [scope, code])
  const bbox = scope === 'bangkok' || !polygons ? null : reportBbox(polygons)
  const sites2025 = hasRecommendations(year)

  const agg = useReportAggregates(code, year)
  const priority = useDssPriority(year)
  const targets = useDssTargets(year, code, DEFAULT_TARGET_PCT)
  const alerts = useDssAlerts(year)
  const recs = useRecommendations(scope === 'subdistrict' ? code : undefined, sites2025 && scope !== 'district')
  // A district report: the district's own priority rank and its top 5 (district level).
  const districtPriority = useDistrictPriority(year, scope === 'district')
  const districtRecs = useDistrictRecommendations(code, scope === 'district' && sites2025)
  const mapData = useReportMapData(year, bbox)
  const [mapReadyKey, setMapReadyKey] = useState<string | null>(null)
  const readyKey = `${scope}:${code}:${year}`
  const onMapReady = useCallback(() => setMapReadyKey(readyKey), [readyKey])

  const needed = [
    agg,
    priority,
    targets,
    alerts,
    ...(sites2025 ? [scope === 'district' ? districtRecs : recs] : []),
    ...(scope === 'district' ? [districtPriority] : []),
    ...(bbox ? [mapData] : []),
  ]
  const failed = needed.find((s) => s.status === 'error')
  const dataReady = needed.every((s) => s.status === 'ready')
  const error = !meta || !polygons ? `Unknown area ${code}` : failed && failed.status === 'error' ? failed.error.message : null
  useReadySignal(dataReady && mapReadyKey === readyKey, error)

  if (error) return <p className="report-error" role="alert">{t.reports.loadError}</p>
  if (!meta || agg.status !== 'ready' || priority.status !== 'ready' || targets.status !== 'ready' || alerts.status !== 'ready' || !dataReady)
    return (
      <p role="status" className="report-loading">
        {t.common.loading}
      </p>
    )

  const a = agg.data
  const districtName = meta.parentName
  const areaName = reportAreaName(scope, meta.name, districtName, t)
  const priorityRows = priority.data.rows
  const sites = sites2025 && scope !== 'district' && recs.status === 'ready' ? recs.data.sites : null
  const districtSites = sites2025 && scope === 'district' && districtRecs.status === 'ready' ? districtRecs.data : null
  const ownDistrict = scope === 'district' && districtPriority.status === 'ready' ? districtPriority.data.rows.find((r) => r.district_code === code) : undefined
  const alertRows = alerts.data.alerts.filter((x) => scope !== 'district' || x.district_code === code)
  const ids = scope === 'subdistrict' ? [code, meta.parentId!, BANGKOK_AREA_ID] : scope === 'district' ? [code, BANGKOK_AREA_ID] : [BANGKOK_AREA_ID]
  const own = scope === 'subdistrict' ? priorityRows.find((r) => r.subdistrict_code === code) : undefined
  const yearText = formatYear(year, language)

  const titles: Record<ReportSectionId, string> = {
    keyFigures: t.reports.secKeyFigures,
    map: t.reports.secMap,
    comparison: t.reports.secComparison,
    priority: t.reports.secPriority,
    gap: t.dss.gapTitle,
    target: t.reports.secTarget.replace('{target}', String(DEFAULT_TARGET_PCT)),
    sites: scope === 'bangkok' ? t.dss.recTitleCity : t.reports.secSites,
    change: t.dss.chTitle,
    alerts: t.reports.secAlerts.replace('{year}', yearText),
    subdistricts: t.reports.secSubdistricts.replace('{district}', meta.name),
    topPriority: t.reports.secTopPriority,
    method: t.reports.secMethod,
  }

  const body: Record<ReportSectionId, () => ReactNode> = {
    keyFigures: () => <KeyFigures areaId={areaId} year={year} previousYear={previousYear} />,
    map: () => (
      <div className="keep">
        <p className="report-caption">
          {(scope === 'bangkok' ? t.reports.mapCaptionBangkok : t.reports.mapCaptionOps).replace('{year}', yearText)}
        </p>
        <ReportMap scope={scope} code={code} year={year} data={mapData.status === 'ready' ? mapData.data : null} label={areaName} onReady={onMapReady} />
        <MapLegend scope={scope} />
        <p className="report-note">{t.reports.mapSource}</p>
      </div>
    ),
    comparison: () => (scope === 'bangkok' ? <DistrictExtremes year={year} /> : <Comparison ids={ids} year={year} />),
    priority: () =>
      ownDistrict && districtPriority.status === 'ready' ? (
        <ul className="report-lines">
          <li>{t.reports.priorityRankDistrict.replace('{rank}', String(ownDistrict.rank)).replace('{total}', String(districtPriority.data.rows.length))}</li>
          <li>{t.reports.priorityLabel.replace('{label}', labelText(ownDistrict.label ?? 'none', t))}</li>
          <li>{subdistrictLabelCountsText(ownDistrict.subdistrict_labels, t)}</li>
        </ul>
      ) : own ? (
        <ul className="report-lines">
          <li>{t.reports.priorityRank.replace('{rank}', String(own.rank)).replace('{total}', String(priorityRows.length))}</li>
          <li>{t.reports.priorityLabel.replace('{label}', labelText(own.label ?? 'none', t))}</li>
        </ul>
      ) : null,
    gap: () => <GapSection agg={a} />,
    target: () => <TargetSection data={targets.data} scope={scope} />,
    sites: () => <SitesSection params={params} sites={sites} districtSites={districtSites} />,
    change: () => <ChangeSection agg={a} />,
    alerts: () => <AlertsSection alerts={alertRows} agg={a} scope={scope} threshold={alerts.data.threshold_people} />,
    subdistricts: () => <SubdistrictsTable rows={priorityRows.filter((r) => r.district_code === code)} targets={targets.data} alerts={alertRows} />,
    topPriority: () => <TopPriority rows={priorityRows} />,
    method: () => <MethodSection />,
  }

  return (
    <article className="report" lang={language} data-report-scope={scope}>
      <style>{reportPageCss(areaName, year, language, t)}</style>
      <header className="report-head">
        <p className="report-indicator">{t.reports.docIndicator}</p>
        <h1>{t.reports.docTitle}</h1>
        <p className="report-area">{areaName}</p>
        <p className="report-meta">
          {t.reports.yearLine.replace('{year}', yearText)} · {t.reports.generated.replace('{date}', formatGeneratedDate(generatedAt, language))}
        </p>
      </header>
      {reportSections(scope).map((id) => (
        <Section key={id} id={id} title={titles[id]}>
          {body[id]()}
        </Section>
      ))}
    </article>
  )
}
