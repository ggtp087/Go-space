import { useEffect, useMemo } from 'react'
import { CircleMarker, GeoJSON, MapContainer, Pane, useMap } from 'react-leaflet'
import type { LatLngBoundsExpression } from 'leaflet'
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson'
import 'leaflet/dist/leaflet.css'
import { getAccessibilityColor, getChoroplethStyle, getOpsPointStyle, mapStyle, NO_RESULT_FILL } from '../../config/mapStyle'
import { districtBoundaries, multiPolygonBounds, subDistrictBoundaries } from '../../data/boundaries'
import { reportAreaPolygons } from './reportGeometry'
import { getAssessmentResult } from '../../data/results'
import type { ReportMapData, ReportScope } from '../../data/reports'
import type { Year } from '../../data/years'

// The report's static maps (no basemap tiles, no interaction, no animation,
// SVG so they stay vector in the PDF):
// - a sub-district or district: OPS points by type and their 400 m service
//   areas, with everything outside the area washed out;
// - Bangkok: access by sub-district on the 5-class 20% scale.

/** A world-sized polygon with the area cut out: drawn semi-opaque white to wash out what lies outside. */
function outsideMask(polygons: Position[][][]): Feature<Polygon> {
  const world: Position[] = [
    [90, -10],
    [120, -10],
    [120, 30],
    [90, 30],
    [90, -10],
  ]
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [world, ...polygons.map((p) => p[0])] } }
}

/**
 * Calls onReady once Leaflet has drawn the layers: it is the last child, so
 * the layers before it are already added when its effect runs. A timer (not
 * requestAnimationFrame, which a hidden tab pauses) lets the SVG settle.
 */
function ReadySignal({ onReady }: { onReady: () => void }) {
  const map = useMap()
  useEffect(() => {
    const timer = window.setTimeout(() => {
      map.invalidateSize({ animate: false })
      onReady()
    }, 50)
    return () => window.clearTimeout(timer)
  }, [map, onReady])
  return null
}

type ReportMapProps = {
  scope: ReportScope
  code: string
  year: Year
  /** OPS + service areas (sub-district, district); unused for Bangkok. */
  data: ReportMapData | null
  label: string
  onReady: () => void
}

export function ReportMap({ scope, code, year, data, label, onReady }: ReportMapProps) {
  const polygons = reportAreaPolygons(scope, code)
  const bounds = useMemo<LatLngBoundsExpression | null>(() => {
    if (!polygons) return null
    const b = multiPolygonBounds(polygons)
    return [
      [b.minLat, b.minLon],
      [b.maxLat, b.maxLon],
    ]
  }, [polygons])
  const areaFeature = useMemo<Feature<MultiPolygon> | null>(() => (polygons ? { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polygons } } : null), [polygons])
  const subdistricts = useMemo(
    () => (scope === 'district' ? { ...subDistrictBoundaries, features: subDistrictBoundaries.features.filter((f) => f.properties.district_id === code) } : null),
    [scope, code],
  )
  if (!bounds || !polygons || !areaFeature) return null

  return (
    <div className="report-map" role="img" aria-label={label}>
      <MapContainer
        bounds={bounds}
        boundsOptions={{ padding: [12, 12] }}
        className="h-full w-full"
        style={{ background: '#FFFFFF' }}
        zoomSnap={0}
        zoomControl={false}
        attributionControl={false}
        dragging={false}
        scrollWheelZoom={false}
        doubleClickZoom={false}
        boxZoom={false}
        keyboard={false}
        touchZoom={false}
        fadeAnimation={false}
        zoomAnimation={false}
        markerZoomAnimation={false}
        inertia={false}
      >
        {scope === 'bangkok' ? (
          <>
            <Pane name="report-choropleth" style={{ zIndex: 410 }}>
              <GeoJSON
                data={subDistrictBoundaries}
                style={(feature) => {
                  const result = feature ? getAssessmentResult(feature.properties.id, year) : undefined
                  return { ...getChoroplethStyle(result ? getAccessibilityColor(result.access_pct) : NO_RESULT_FILL), weight: 0.4 }
                }}
              />
            </Pane>
            <Pane name="report-districts" style={{ zIndex: 420 }}>
              <GeoJSON data={districtBoundaries} style={{ color: '#1F2937', weight: 0.9, fill: false, interactive: false }} />
              <GeoJSON data={areaFeature} style={{ color: '#111827', weight: 1.6, fill: false, interactive: false }} />
            </Pane>
          </>
        ) : (
          <>
            {/* One pane-level opacity, so overlapping service areas read as one even tint (no darker overlaps). */}
            <Pane name="report-service-areas" style={{ zIndex: 410, opacity: 0.4 }}>
              {data && (
                <GeoJSON
                  data={data.serviceAreas}
                  style={{ stroke: false, fill: true, fillColor: mapStyle.serviceArea.fillColor, fillOpacity: 1, interactive: false }}
                />
              )}
            </Pane>
            <Pane name="report-ops" style={{ zIndex: 420 }}>
              {data?.ops.features.map((f) => (
                <CircleMarker
                  key={f.properties.ops_id}
                  center={[f.geometry.coordinates[1], f.geometry.coordinates[0]]}
                  pathOptions={{ ...getOpsPointStyle(f.properties.ops_type, f.properties.ops_area_sqm), interactive: false }}
                />
              ))}
            </Pane>
            <Pane name="report-mask" style={{ zIndex: 430 }}>
              <GeoJSON data={outsideMask(polygons)} style={{ stroke: false, fill: true, fillColor: '#FFFFFF', fillOpacity: 0.72, interactive: false }} />
            </Pane>
            <Pane name="report-boundaries" style={{ zIndex: 440 }}>
              {subdistricts && <GeoJSON data={subdistricts} style={{ color: '#6B7280', weight: 0.8, dashArray: '3 3', fill: false, interactive: false }} />}
              <GeoJSON data={areaFeature} style={{ color: '#111827', weight: 2, fill: false, interactive: false }} />
            </Pane>
          </>
        )}
        <ReadySignal onReady={onReady} />
      </MapContainer>
    </div>
  )
}
