import type { PathOptions } from 'leaflet'
import type { GapClass } from '../data/dssGap'

// Gap Grid (DSS function 2): walking distance to the nearest open OPS for
// cells outside the service area. A sequential yellow -> dark red ramp that
// ends in maroon, so it doesn't read as the accessibility scale (red-orange,
// orange, yellow, greens) — the two are never on the same map.
export const GAP_CLASS_COLORS: Record<GapClass, string> = {
  1: '#FEF3B4',
  2: '#FDBE5A',
  3: '#F4793B',
  4: '#D7301F',
  5: '#7F0000',
}

export const GAP_CLASSES: readonly GapClass[] = [1, 2, 3, 4, 5]

/** Critical cells: a near-black outline over the class fill. */
export const GAP_CRITICAL_COLOR = '#111827'

export function getGapCellStyle(gapClass: GapClass): PathOptions {
  return { fillColor: GAP_CLASS_COLORS[gapClass], fillOpacity: 0.85, color: '#FFFFFF', weight: 0.3, opacity: 0.6 }
}

export function getGapCriticalStyle(): PathOptions {
  return { fill: false, color: GAP_CRITICAL_COLOR, weight: 1, opacity: 0.9, interactive: false }
}

export function getGapServiceAreaStyle(): PathOptions {
  return { fill: true, fillColor: '#2E7D5B', fillOpacity: 0.08, color: '#2E7D5B', weight: 1.5, dashArray: '4 3', interactive: false }
}

export function getGapBoundaryStyle(): PathOptions {
  return { fill: false, color: '#374151', weight: 2, interactive: false }
}

// Recommended sites (DSS function 3): indigo, so they stand apart from the
// yellow -> maroon distance ramp and the green existing service area.
export const REC_SITE_COLOR = '#4338CA'

/** A recommended site's 400 m walk: indigo outline over a white casing, so it reads over the dark distance classes. */
export function getRecServiceAreaStyle(): PathOptions {
  return { fill: true, fillColor: REC_SITE_COLOR, fillOpacity: 0.18, color: REC_SITE_COLOR, weight: 2.25, opacity: 1, interactive: false }
}

export function getRecServiceAreaCasingStyle(): PathOptions {
  return { fill: false, color: '#FFFFFF', weight: 5, opacity: 0.95, interactive: false }
}

/** Citywide map background: every sub-district, thin and light. */
export function getRecSubdistrictStyle(): PathOptions {
  return { fill: true, fillColor: '#F8FAFC', fillOpacity: 1, color: '#CBD5E1', weight: 0.6, interactive: false }
}
