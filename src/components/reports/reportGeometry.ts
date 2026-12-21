import type { Position } from 'geojson'
import { bangkokOutline, getDistrictFeature, getSubDistrictFeature, multiPolygonBounds } from '../../data/boundaries'
import type { ReportScope } from '../../data/reports'

const BBOX_PAD_DEG = 0.004

/** The area's outline (MultiPolygon coordinates); Bangkok = the city outline; null for an unknown code. */
export function reportAreaPolygons(scope: ReportScope, code: string): Position[][][] | null {
  if (scope === 'bangkok') return bangkokOutline.coordinates
  const feature = scope === 'district' ? getDistrictFeature(code) : getSubDistrictFeature(code)
  return feature ? feature.geometry.coordinates : null
}

/** "minLon,minLat,maxLon,maxLat" around the area, for /api/ops and /api/service-areas. */
export function reportBbox(polygons: Position[][][]): string {
  const b = multiPolygonBounds(polygons)
  return [b.minLon - BBOX_PAD_DEG, b.minLat - BBOX_PAD_DEG, b.maxLon + BBOX_PAD_DEG, b.maxLat + BBOX_PAD_DEG].map((n) => n.toFixed(5)).join(',')
}
