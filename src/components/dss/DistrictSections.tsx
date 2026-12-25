import { useMemo, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { GeoJSON, MapContainer, Pane } from 'react-leaflet'
import type { LatLngBoundsExpression } from 'leaflet'
import type { Feature, Geometry } from 'geojson'
import 'leaflet/dist/leaflet.css'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { DssInfo, LabelChip } from './DssParts'
import { formatP75 } from './dssText'
import { GapLegend } from './GapLegend'
import { SiteLayers } from './SiteLayers'
import { RecommendLegend } from './RecommendTable'
import { getGapBoundaryStyle, getGapCellStyle, getGapCriticalStyle, getGapServiceAreaStyle } from '../../config/gapStyle'
import { getDistrictFeature, multiPolygonBounds } from '../../data/boundaries'
import { subdistrictName, type DssPriorityRow } from '../../data/dss'
import { useDistrictGapGrid, useDistrictRecommendations, type DistrictGapGridResponse, type DistrictGapShapeProperties, type DistrictRecommendationsResponse } from '../../data/dssDistrict'
import { RECOMMEND_YEAR } from '../../data/dssRecommend'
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

/**
 * The district's walking-distance map: its cells dissolved by distance class
 * (and critical cells outlined) — at most 10 shapes even for the largest
 * district; each cell is on its sub-district's page. The merged service area
 * and the district boundary on top; children (e.g. sites) above that.
 */
export function DistrictGapMap({ data, label, children }: { data: DistrictGapGridResponse; label: string; children?: ReactNode }) {
  const boundary = getDistrictFeature(data.district.code)
  const bounds = useMemo<LatLngBoundsExpression | null>(() => {
    if (!boundary) return null
    const b = multiPolygonBounds(boundary.geometry.coordinates)
    return [
      [b.minLat, b.minLon],
      [b.maxLat, b.maxLon],
    ]
  }, [boundary])
  const critical = useMemo(() => ({ ...data.shapes, features: data.shapes.features.filter((f) => f.properties.critical) }), [data.shapes])
  if (!bounds || !boundary) return null
  return (
    <div className="h-[460px] overflow-hidden rounded-lg border border-line bg-white" role="img" aria-label={label} data-district-gap-map>
      <MapContainer
        key={`${data.district.code}-${data.year}`}
        bounds={bounds}
        boundsOptions={{ padding: [16, 16] }}
        className="h-full w-full"
        style={{ background: '#FFFFFF' }}
        zoomSnap={0.25}
        zoomDelta={0.5}
        zoomControl
        attributionControl={false}
        scrollWheelZoom
        minZoom={10}
        maxZoom={17}
      >
        <Pane name="district-gap-shapes" style={{ zIndex: 410 }}>
          <GeoJSON
            key={`shapes-${data.year}-${data.district.code}`}
            data={data.shapes}
            style={(feature) => ({ ...getGapCellStyle((feature as Feature<Geometry, DistrictGapShapeProperties>).properties.class), interactive: false })}
          />
        </Pane>
        <Pane name="district-gap-critical" style={{ zIndex: 420, pointerEvents: 'none' }}>
          <GeoJSON key={`critical-${data.year}-${data.district.code}`} data={critical} style={getGapCriticalStyle} />
        </Pane>
        <Pane name="district-gap-service-area" style={{ zIndex: 430, pointerEvents: 'none' }}>
          {data.service_area && <GeoJSON key={`sa-${data.year}-${data.district.code}`} data={data.service_area} style={getGapServiceAreaStyle} />}
        </Pane>
        <Pane name="district-gap-boundary" style={{ zIndex: 440, pointerEvents: 'none' }}>
          <GeoJSON key={`boundary-${data.district.code}`} data={boundary} style={getGapBoundaryStyle} />
        </Pane>
        {children}
      </MapContainer>
    </div>
  )
}

/** /dss/district/:code — walking distance to the nearest open public space (Gap Grid, dissolved by class). */
export function DistrictGapSection({ year, code, name }: { year: number; code: string; name: string }) {
  const { t, language } = useLanguage()
  const state = useDistrictGapGrid(year, code)
  useSessionEndedOn401(state.status === 'error' ? state.error : null)
  const yearText = formatYear(year, language)
  const p75 = state.status === 'ready' ? formatP75(state.data.threshold.p75_population) : '…'
  return (
    <Card
      className="mt-6"
      title={t.dss.gapTitle}
      subtitle={t.dss.gapSubtitleDistrict.replace('{year}', yearText)}
      info={<DssInfo name={t.dss.gapInfoName} answers={t.dss.gapInfoAnswers.replace('{year}', yearText)} decides={t.dss.gapInfoDecides.replace('{p75}', p75).replace('{year}', yearText)} />}
    >
      {state.status === 'ready' ? (
        <div className="flex gap-6">
          <div className="min-w-0 flex-1">
            <DistrictGapMap data={state.data} label={t.dss.gapMapLabelDistrict.replace('{name}', name)} />
          </div>
          <div className="w-72 flex-none">
            <GapLegend data={state.data} boundaryLabel={t.dss.gapBoundaryDistrict} />
          </div>
        </div>
      ) : (
        <LoadState status={state.status} retry={state.retry} loading={t.dss.gapLoading} error={t.dss.gapLoadError} />
      )}
    </Card>
  )
}

function DistrictSiteTable({ data }: { data: DistrictRecommendationsResponse }) {
  const { t, language } = useLanguage()
  const pct = (v: number) => formatPct(v, PCT_DECIMALS.access_pct)
  const th = 'border-b border-line px-2.5 py-2'
  return (
    <table className="w-full border-collapse text-[13px]" data-rec-table="district">
      <thead>
        <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
          <th scope="col" className={`${th} text-right`}>{t.dss.recColRank}</th>
          <th scope="col" className={`${th} text-left`}>{t.dss.colSubdistrict}</th>
          <th scope="col" className={`${th} text-right`}>{t.dss.recColPeopleDistrict}</th>
          <th scope="col" className={`${th} text-right`}>{t.dss.recColPeopleAll}</th>
          <th scope="col" className={`${th} text-right`}>{t.dss.recColDistrictAccess}</th>
          <th scope="col" className={`${th} text-right`}>{t.dss.recColBangkok}</th>
        </tr>
      </thead>
      <tbody>
        {data.sites.map((site) => (
          <tr key={site.rank} className="border-b border-line/60" data-site={site.rank}>
            <td className="px-2.5 py-2 text-right font-semibold text-ink tabular-nums">{site.rank}</td>
            <td className="px-2.5 py-2 whitespace-nowrap">
              <Link to={`/dss/subdistrict/${site.subdistrict.code}`} className="font-semibold text-ink hover:text-green-700">
                {language === 'th' ? site.subdistrict.name_th : site.subdistrict.name_en}
              </Link>
            </td>
            <td className="px-2.5 py-2 text-right font-semibold text-ink tabular-nums">{t.dss.recPeopleGained.replace('{count}', formatCount(Math.round(site.people_gained_district)))}</td>
            <td className="px-2.5 py-2 text-right text-slate tabular-nums">{formatCount(Math.round(site.people_gained))}</td>
            <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums">
              {pct(site.district_access_before)} <span className="text-mist">→</span> {pct(site.district_access_after)}
            </td>
            <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums">
              {pct(site.bangkok_access_before)} <span className="text-mist">→</span> {pct(site.bangkok_access_after)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** /dss/district/:code — the district's top 5 sites (2025): picked for the people gained inside the district, no double counting. */
export function DistrictRecommendationsSection({ year, code, name }: { year: number; code: string; name: string }) {
  const { t, language } = useLanguage()
  const sites = useDistrictRecommendations(code)
  const grid = useDistrictGapGrid(RECOMMEND_YEAR, code)
  useSessionEndedOn401(sites.status === 'error' ? sites.error : grid.status === 'error' ? grid.error : null)
  const recYear = formatYear(RECOMMEND_YEAR, language)
  const size = sites.status === 'ready' ? sites.data.assumed_area_sqm.toLocaleString('en-US', { maximumFractionDigits: 1 }) : '…'
  return (
    <Card
      className="mt-6"
      title={t.dss.recTitleSubdistrict}
      subtitle={t.dss.recSubtitleDistrict.replace('{year}', recYear)}
      info={<DssInfo name={t.dss.recInfoName} answers={t.dss.recInfoDistrictAnswers.replace('{year}', recYear).replace('{size}', size)} decides={t.dss.recInfoDistrictDecides} />}
    >
      {year !== RECOMMEND_YEAR && (
        <p className="mb-3 text-[12.5px] text-slate" data-rec-only-year>
          {t.dss.recOnlyYear.replaceAll('{year}', recYear)}
        </p>
      )}
      {sites.status === 'ready' && grid.status === 'ready' ? (
        sites.data.sites.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-2 p-4 text-[13px] text-slate" data-rec-empty>
            {t.dss.recNoCritical}
          </p>
        ) : (
          <>
            <DistrictGapMap data={grid.data} label={t.dss.recMapLabelDistrict.replace('{name}', name)}>
              <SiteLayers data={sites.data} />
            </DistrictGapMap>
            <div className="mt-3">
              <RecommendLegend />
            </div>
            <div className="mt-4 overflow-x-auto">
              <DistrictSiteTable data={sites.data} />
            </div>
            <p className="mt-3 text-[12px] text-slate" data-rec-notes>
              {t.dss.recNote} · {t.dss.recCumulative} · {t.dss.recAssumedSize.replace('{size}', size)}
            </p>
          </>
        )
      ) : (
        <LoadState
          status={sites.status === 'error' || grid.status === 'error' ? 'error' : 'loading'}
          retry={() => {
            sites.retry()
            grid.retry()
          }}
          loading={t.dss.recLoading}
          error={t.dss.recLoadError}
        />
      )}
    </Card>
  )
}

/** /dss/district/:code — its sub-districts (Bangkok rank, people without access, access, label), each linking to its page. */
export function DistrictSubdistrictsTable({ rows, districtName, total }: { rows: DssPriorityRow[]; districtName: string; total: number }) {
  const { t, language } = useLanguage()
  const navigate = useNavigate()
  const th = 'border-b border-line px-2.5 py-2'
  return (
    <Card className="mt-6" title={t.dss.districtSubdistrictsTitle.replace('{district}', districtName)} subtitle={t.dss.districtSubdistrictsSubtitle}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]" data-district-subdistricts>
          <thead>
            <tr className="text-[11px] font-bold uppercase tracking-[.4px] text-mist">
              <th scope="col" className={`${th} text-right`}>{t.dss.colRank}</th>
              <th scope="col" className={`${th} text-left`}>{t.reports.formSubdistrict}</th>
              <th scope="col" className={`${th} text-right`}>{t.dss.colPeople}</th>
              <th scope="col" className={`${th} text-right`}>{t.dss.colAccess}</th>
              <th scope="col" className={`${th} text-right`}>{t.dss.colShare}</th>
              <th scope="col" className={`${th} text-left`}>{t.dss.colLabel}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const href = `/dss/subdistrict/${row.subdistrict_code}`
              const name = subdistrictName(row, language)
              return (
                <tr key={row.subdistrict_code} data-code={row.subdistrict_code} onClick={() => navigate(href)} className="cursor-pointer border-b border-line/60 hover:bg-green-50/60">
                  <td className="px-2.5 py-2 text-right text-slate tabular-nums">{t.dss.rankOf.replace('{rank}', String(row.rank)).replace('{total}', formatCount(total))}</td>
                  <td className="px-2.5 py-2 whitespace-nowrap">
                    <Link to={href} aria-label={t.dss.openRow.replace('{name}', name)} className="font-semibold text-ink hover:text-green-700" onClick={(event) => event.stopPropagation()}>
                      {name}
                    </Link>
                  </td>
                  <td className="px-2.5 py-2 text-right font-semibold text-ink tabular-nums">{formatCount(Math.round(row.people_without_access))}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{formatPct(row.access_pct, PCT_DECIMALS.access_pct)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{formatPct(row.share_ops_pct, PCT_DECIMALS.share_ops_pct)}</td>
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
