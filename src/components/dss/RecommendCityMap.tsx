import { useMemo } from 'react'
import { GeoJSON, MapContainer, Pane } from 'react-leaflet'
import type { LatLngBoundsExpression } from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { getGapBoundaryStyle, getRecSubdistrictStyle } from '../../config/gapStyle'
import { bangkokOutline, multiPolygonBounds, subDistrictBoundaries } from '../../data/boundaries'
import type { RecommendationsResponse } from '../../data/dssRecommend'
import { useLanguage } from '../../i18n/LanguageContext'
import { SiteLayers } from './SiteLayers'

/** All of Bangkok (sub-district outlines, no basemap) with the citywide recommended sites. */
export function RecommendCityMap({ data }: { data: RecommendationsResponse }) {
  const { t } = useLanguage()
  const bounds = useMemo<LatLngBoundsExpression>(() => {
    const b = multiPolygonBounds(bangkokOutline.coordinates)
    return [
      [b.minLat, b.minLon],
      [b.maxLat, b.maxLon],
    ]
  }, [])
  return (
    <div className="h-[560px] overflow-hidden rounded-lg border border-line bg-white" role="img" aria-label={t.dss.recCityMapLabel}>
      <MapContainer
        bounds={bounds}
        boundsOptions={{ padding: [12, 12] }}
        className="h-full w-full"
        style={{ background: '#FFFFFF' }}
        zoomSnap={0.25}
        zoomDelta={0.5}
        zoomControl
        attributionControl={false}
        scrollWheelZoom
        minZoom={9}
        maxZoom={17}
      >
        <Pane name="rec-subdistricts" style={{ zIndex: 410 }}>
          <GeoJSON data={subDistrictBoundaries} style={getRecSubdistrictStyle} />
        </Pane>
        <Pane name="rec-bangkok" style={{ zIndex: 420, pointerEvents: 'none' }}>
          <GeoJSON data={bangkokOutline} style={getGapBoundaryStyle} />
        </Pane>
        <SiteLayers data={data} />
      </MapContainer>
    </div>
  )
}
