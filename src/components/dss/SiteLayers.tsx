import { useMemo } from 'react'
import { divIcon } from 'leaflet'
import { GeoJSON, Marker, Pane, Tooltip } from 'react-leaflet'
import { getRecServiceAreaCasingStyle, getRecServiceAreaStyle, REC_SITE_COLOR } from '../../config/gapStyle'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { siteSubdistrictName } from '../../data/dssRecommend'
import { formatCount } from '../../data/opsCounts'
import { useLanguage } from '../../i18n/LanguageContext'

function numberIcon(rank: number) {
  return divIcon({
    className: '',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    html: `<span data-site-marker="${rank}" style="display:flex;width:24px;height:24px;align-items:center;justify-content:center;border-radius:9999px;background:${REC_SITE_COLOR};color:#fff;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.35);font:700 11.5px/1 system-ui,sans-serif">${rank}</span>`,
  })
}

/** What SiteLayers draws: a list's numbered sites and their service areas (a citywide, sub-district or district list). */
export type SiteLayerData = {
  scope: string
  subdistrict?: { code: string } | null
  district?: { code: string } | null
  sites: { rank: number; point: [number, number]; people_gained: number; subdistrict: { name_en: string; name_th: string } }[]
  service_areas: FeatureCollection<Polygon | MultiPolygon, { rank: number }>
}

/** Inside a MapContainer: each recommended site's 400 m walk (filled) and its numbered point. */
export function SiteLayers({ data }: { data: SiteLayerData }) {
  const { t, language } = useLanguage()
  const icons = useMemo(() => data.sites.map((site) => numberIcon(site.rank)), [data.sites])
  const key = `${data.scope}-${data.subdistrict?.code ?? data.district?.code ?? 'bkk'}`
  return (
    <>
      <Pane name="rec-service-areas" style={{ zIndex: 450, pointerEvents: 'none' }}>
        <GeoJSON key={`rec-sa-casing-${key}`} data={data.service_areas} style={getRecServiceAreaCasingStyle} />
        <GeoJSON key={`rec-sa-${key}`} data={data.service_areas} style={getRecServiceAreaStyle} />
      </Pane>
      {data.sites.map((site, i) => (
        <Marker key={`${key}-${site.rank}`} position={[site.point[1], site.point[0]]} icon={icons[i]} keyboard={false}>
          <Tooltip direction="top" offset={[0, -12]}>
            {t.dss.recMarkerTooltip
              .replace('{rank}', String(site.rank))
              .replace('{name}', siteSubdistrictName(site, language))
              .replace('{people}', formatCount(Math.round(site.people_gained)))}
          </Tooltip>
        </Marker>
      ))}
    </>
  )
}
