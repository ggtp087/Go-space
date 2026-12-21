import { useMemo, type ReactNode } from 'react'
import { GeoJSON, MapContainer, Pane } from 'react-leaflet'
import type { LatLngBoundsExpression, Layer } from 'leaflet'
import type { Feature, Geometry } from 'geojson'
import 'leaflet/dist/leaflet.css'
import { getGapBoundaryStyle, getGapCellStyle, getGapCriticalStyle, getGapServiceAreaStyle } from '../../config/gapStyle'
import { getSubDistrictFeature, multiPolygonBounds } from '../../data/boundaries'
import type { GapCellProperties, GapGridResponse } from '../../data/dssGap'
import { formatCount } from '../../data/opsCounts'
import { useLanguage } from '../../i18n/LanguageContext'

/**
 * The sub-district's cells outside the service area, filled by walking-distance
 * class; critical cells outlined; the merged 400 m service area (dashed) and
 * the sub-district boundary on top. No basemap tiles (the GIS look of the
 * Dashboard maps). Hover a cell for its distance and people. Children (e.g.
 * recommended sites) are drawn on top.
 */
export function GapGridMap({ data, name, label, children }: { data: GapGridResponse; name: string; label?: string; children?: ReactNode }) {
  const { t } = useLanguage()
  const boundary = getSubDistrictFeature(data.subdistrict.code)
  const bounds = useMemo<LatLngBoundsExpression | null>(() => {
    if (!boundary) return null
    const b = multiPolygonBounds(boundary.geometry.coordinates)
    return [
      [b.minLat, b.minLon],
      [b.maxLat, b.maxLon],
    ]
  }, [boundary])
  const critical = useMemo(() => ({ ...data.cells, features: data.cells.features.filter((f) => f.properties.critical) }), [data.cells])
  if (!bounds || !boundary) return null

  const bindTooltip = (feature: Feature<Geometry, GapCellProperties>, layer: Layer) => {
    const p = feature.properties
    const text = t.dss.gapCellTooltip.replace('{distance}', formatCount(Math.round(p.distance_m))).replace('{people}', formatCount(Math.round(p.population)))
    layer.bindTooltip(p.critical ? `${text} · ${t.dss.gapCellTooltipCritical}` : text, { sticky: true, direction: 'top' })
  }

  return (
    <div className="h-[460px] overflow-hidden rounded-lg border border-line bg-white" role="img" aria-label={label ?? t.dss.gapMapLabel.replace('{name}', name)}>
      <MapContainer
        key={`${data.subdistrict.code}-${data.year}`}
        bounds={bounds}
        boundsOptions={{ padding: [16, 16] }}
        className="h-full w-full"
        // leaflet.css paints the container #ddd; the GIS look is plain white.
        style={{ background: '#FFFFFF' }}
        // Quarter zoom steps, so a long, narrow sub-district still fills the frame.
        zoomSnap={0.25}
        zoomDelta={0.5}
        zoomControl
        attributionControl={false}
        scrollWheelZoom
        minZoom={11}
        maxZoom={18}
      >
        <Pane name="gap-cells" style={{ zIndex: 410 }}>
          <GeoJSON
            key={`cells-${data.year}-${data.subdistrict.code}-${t.dss.gapCellTooltip}`}
            data={data.cells}
            style={(feature) => getGapCellStyle((feature as Feature<Geometry, GapCellProperties>).properties.class)}
            onEachFeature={bindTooltip}
          />
        </Pane>
        <Pane name="gap-critical" style={{ zIndex: 420, pointerEvents: 'none' }}>
          <GeoJSON key={`critical-${data.year}-${data.subdistrict.code}`} data={critical} style={getGapCriticalStyle} />
        </Pane>
        <Pane name="gap-service-area" style={{ zIndex: 430, pointerEvents: 'none' }}>
          {data.service_area && <GeoJSON key={`sa-${data.year}-${data.subdistrict.code}`} data={data.service_area} style={getGapServiceAreaStyle} />}
        </Pane>
        <Pane name="gap-boundary" style={{ zIndex: 440, pointerEvents: 'none' }}>
          <GeoJSON key={`boundary-${data.subdistrict.code}`} data={boundary} style={getGapBoundaryStyle} />
        </Pane>
        {children}
      </MapContainer>
    </div>
  )
}
