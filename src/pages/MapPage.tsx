import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { GeoJSON, MapContainer, Marker, Pane, ScaleControl, TileLayer, useMapEvents } from 'react-leaflet'
import { circleMarker, divIcon } from 'leaflet'
import type { FitBoundsOptions, LatLng, LatLngBoundsExpression, LatLngTuple, Map as LeafletMap, PathOptions } from 'leaflet'
import type { Feature, FeatureCollection, GeometryObject, LineString, MultiLineString, MultiPolygon, Point, Polygon, Position } from 'geojson'
import 'leaflet/dist/leaflet.css'
import {
  getAllServiceAreasStyle,
  getDistrictFillOnlyStyle,
  getDistrictHaloStyle,
  getDistrictOutlineStyle,
  getNetworkStyle,
  getOpsPointRadius,
  getOpsPointStyle,
  getOpsTypeColor,
  getSelectionHaloStyle,
  getSelectionStyle,
  getServiceAreaStyle,
  getSubDistrictStyle,
  mapStyle,
  zoomPadding,
  type BasemapKey,
} from '../config/mapStyle'
import {
  bangkokBoundaryPositions,
  districtBoundaries,
  getDistrictFeature,
  getSubDistrictFeature,
  multiPolygonBounds,
  multiPolygonCentroid,
  subDistrictBoundaries,
} from '../data/boundaries'
import { basemapOptions } from '../config/basemaps'
import { formatPct, PCT_DECIMALS } from '../lib/format'
import { localizedName } from '../i18n/localizedName'
import { BANGKOK_AREA_ID, areaHasAnyData, getAreaMeta, getAreaRow, getAssessmentResult, getMetricSeries } from '../data/results'
import { formatOptionCount, opsCountForType } from '../data/opsCounts'
import { mapLayers } from '../config/mapLayers'
import type { OpsType } from '../config/opsTypes'
import {
  DETAIL_LAYER_MIN_ZOOM,
  OPS_POLYGON_MIN_ZOOM,
  entranceStyle,
  getOpsPolygonHaloStyle,
  getOpsPolygonStyle,
  getPopulationCellStyle,
  populationClasses,
  roadStyleByBasemap,
} from '../config/mapStyle'
import type { ApiViewportCollection } from '../data/api/client'
import { useViewportLayer, type Viewport } from '../data/viewportLayers'
import { useNearbySpaces, useOpsAnalysis, useOpsPoints, useServiceAreasById, type OpsAnalysis, type OpsPointProperties } from '../data/mapHooks'
import { DataStateNotice } from '../components/ui/DataStateNotice'
import { fillYearRange } from '../data/years'
import { opsTypeFilterValues, opsTypeValues, type OpsTypeFilter } from '../config/opsTypes'
import { Chip } from '../components/ui/Chip'
import { DonutChart } from '../components/ui/DonutChart'
import { ProgressBar } from '../components/ui/ProgressBar'
import { SegmentedControl } from '../components/ui/SegmentedControl'
import { Select } from '../components/ui/Select'
import { SidePanel } from '../components/ui/SidePanel'
import { Toggle } from '../components/ui/Toggle'
import { TrendLine } from '../components/ui/TrendLine'
import { YearSelect } from '../components/ui/YearSelect'
import { Button } from '../components/ui/Button'
import { formatYear } from '../i18n/formatYear'
import { formatAreaSqKm, formatAreaSqm } from '../i18n/formatArea'
import { useLanguage } from '../i18n/LanguageContext'
import type { Language } from '../i18n/LanguageContext'
import type { Strings } from '../i18n/strings'
import { useYear } from '../state/YearContext'
import { useArea } from '../state/AreaContext'
import { MIN_LABEL_FOOTPRINT_PX, escapeLabelText, estimateLabelBox, labelBoxesOverlap, type LabelBox } from '../components/map/labelPlacement'

// Starting view + hard pan/zoom limits for the map. The bounds are a
// placeholder padded box around Bangkok; once district boundary data exists,
// these should derive from that extent instead of being hand-picked.
const BANGKOK_CENTER: LatLngTuple = [13.7563, 100.5018]
const BANGKOK_ZOOM = 11
const MAP_MIN_ZOOM = 10
const MAP_MAX_ZOOM = 19
const BANGKOK_MAX_BOUNDS: LatLngBoundsExpression = [
  [13.4, 100.2],
  [14.05, 101.05],
]
const MAX_BOUNDS_VISCOSITY = 0.8

// The bundled district/sub-district boundaries (real data, identical to the DB).
const mapData = { districts: districtBoundaries, subDistricts: subDistrictBoundaries }

// OPS analysis card layout. Below this map-area width, the card docks to the
// bottom as a sheet instead of the top-right corner.
const NARROW_MAP_BREAKPOINT = 640
// Caps how far "Zoom to service area" zooms in — a ~300-400 m-wide area
// doesn't need to go past neighborhood scale.
const ANALYSIS_MAX_ZOOM = 16

/** Keeps the service-area/network geometry clear of the docked analysis card, on whichever side it's docked to. */
function getAnalysisFitBoundsOptions(narrow: boolean): FitBoundsOptions {
  const padding = narrow ? zoomPadding.narrow : zoomPadding.wide
  return {
    paddingTopLeft: [padding.left, padding.top],
    paddingBottomRight: [padding.right, padding.bottom],
    maxZoom: ANALYSIS_MAX_ZOOM,
  }
}

function ringToLatLngs(ring: Position[]): LatLngTuple[] {
  return ring.map(([lon, lat]) => [lat, lon] as LatLngTuple)
}

/** The ring to fit the map to for the current district/sub-district selection — the sub-district if one's picked, else the district, else the whole Bangkok outline. */
function getAreaFitLatLngs(districtId: string, subDistrictId: string): LatLngTuple[] {
  // District and sub-district geometry are both MultiPolygon — flatten every
  // member polygon's outer ring, since fitBounds just needs the full set of
  // boundary points to compute its bounding box from.
  if (subDistrictId !== 'all') {
    const feature = getSubDistrictFeature(subDistrictId)
    if (feature) return feature.geometry.coordinates.flatMap((polygon) => ringToLatLngs(polygon[0]))
  }
  if (districtId !== 'all') {
    const feature = getDistrictFeature(districtId)
    if (feature) return feature.geometry.coordinates.flatMap((polygon) => ringToLatLngs(polygon[0]))
  }
  return ringToLatLngs(bangkokBoundaryPositions)
}

type SavedView = { center: LatLng; zoom: number }
type OpsSelection = { opsId: string; mode: 'preview' | 'zoomed'; savedView: SavedView | null }

export function MapPage() {
  const { t, language } = useLanguage()
  const { year, setYear, years } = useYear()
  const { districtId, setDistrictId, subDistrictId, setSubDistrictId } = useArea()

  const [leftCollapsed, setLeftCollapsed] = useState(false)
  const [rightCollapsed, setRightCollapsed] = useState(false)
  const [layerState, setLayerState] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(mapLayers.map((layer) => [layer.id, layer.defaultOn])),
  )
  const [selectedType, setSelectedType] = useState<OpsTypeFilter>('all')
  const [basemap, setBasemap] = useState(basemapOptions[0].value)
  const activeBasemap = basemapOptions.find((option) => option.value === basemap) ?? basemapOptions[0]
  const basemapLabelsByValue: Record<string, string> = {
    gis: t.map.basemapLabels.gis,
    osm: t.map.basemapLabels.osm,
    satellite: t.map.basemapLabels.satellite,
  }
  const basemapSegmentOptions = basemapOptions.map((option) => ({ value: option.value, label: basemapLabelsByValue[option.value] ?? option.label }))

  const mapRef = useRef<LeafletMap | null>(null)
  const mapWrapperRef = useRef<HTMLDivElement | null>(null)
  // MapContainer's forwarded ref (mapRef) only resolves on a second render
  // pass (react-leaflet wires it up via state internally), so it's still
  // null during any mount-time effect here. This state, set from the
  // MapEventBridge child below (which reads the map via context instead),
  // is what mount-time effects that need the map instance should use.
  const [map, setMap] = useState<LeafletMap | null>(null)
  // The map's bbox + zoom, reported debounced after pans/zooms — drives the
  // zoomed-in layers (roads, population grid, OPS polygons).
  const [viewport, setViewport] = useState<Viewport | null>(null)
  const zoom = viewport?.zoom ?? BANGKOK_ZOOM
  // OPS markers for the year (opened_year <= year), from the API.
  const { points: opsPoints, key: opsPointsKey, error: opsPointsError, retry: retryOpsPoints } = useOpsPoints(year)

  // Drives the analysis card's docked-corner vs. bottom-sheet layout.
  const [mapAreaWidth, setMapAreaWidth] = useState(0)
  const isNarrowMapArea = mapAreaWidth > 0 && mapAreaWidth < NARROW_MAP_BREAKPOINT

  const isGisBasemap = basemap === 'gis'
  // basemapOptions' own `value` is typed as a plain string (it's generic,
  // reusable config); this is the one place that narrows it back to the
  // literal union every basemap-keyed style lookup below expects.
  const currentBasemap = basemap as BasemapKey
  const districtHaloStyle = getDistrictHaloStyle(currentBasemap)

  const isWholeCity = districtId === 'all'
  // Every option carries its OPS count for the selected type and year:
  // "Sathon (1,234)". Counts are the loaded /api/results rows (each OPS once,
  // in its primary_subdistrict_id) — the same numbers as the Dashboard KPI.
  // "All districts" is Bangkok; "All sub-districts" is the selected district
  // (Bangkok while no district is chosen).
  const optionWithCount = t.filters.optionWithCount
  const withOpsCount = useCallback(
    (label: string, areaId: string): string => {
      const counts = getAssessmentResult(areaId, year)?.ops_count
      return counts ? formatOptionCount(optionWithCount, label, opsCountForType(counts, selectedType)) : label
    },
    [year, selectedType, optionWithCount],
  )
  const districtOptions = useMemo(
    () => [
      { value: 'all', label: withOpsCount(t.dashboard.areaSelectAllLabel, BANGKOK_AREA_ID) },
      ...mapData.districts.features.map((feature) => ({
        value: feature.properties.id,
        label: withOpsCount(localizedName(feature.properties.name, feature.properties.name_th, language), feature.properties.id),
      })),
    ],
    [t.dashboard.areaSelectAllLabel, language, withOpsCount],
  )
  const subDistrictOptions = useMemo(
    () => [
      { value: 'all', label: withOpsCount(t.filters.allSubDistricts, isWholeCity ? BANGKOK_AREA_ID : districtId) },
      ...mapData.subDistricts.features
        .filter((feature) => feature.properties.district_id === districtId)
        .map((feature) => ({
          value: feature.properties.id,
          label: withOpsCount(localizedName(feature.properties.name, feature.properties.name_th, language), feature.properties.id),
        })),
    ],
    [districtId, isWholeCity, t.filters.allSubDistricts, language, withOpsCount],
  )

  // Identifies the current filter combination — used to force the ops/
  // service-area GeoJSON layers (whose `data` prop only applies at
  // creation) to remount when the visible set actually changes.
  const visibleOpsFilterKey = `${selectedType}-${districtId}-${subDistrictId}`

  // A point belongs to an area by its subdistrict_id → district_id — the
  // same join the real primary_subdistrict_id column would drive. Kept
  // separate from the type filter below (rather than one combined check) so
  // effects further down can tell "excluded by area" from "excluded by
  // type" apart — those two need different camera behavior when they drop
  // the currently-selected park.
  const visibleByAreaIdSet = useMemo(() => {
    const subDistrictIdsInDistrict =
      !isWholeCity && subDistrictId === 'all'
        ? new Set(mapData.subDistricts.features.filter((f) => f.properties.district_id === districtId).map((f) => f.properties.id))
        : null

    const ids = opsPoints.features
      .filter((feature) => {
        if (subDistrictId !== 'all') return feature.properties.subdistrict_id === subDistrictId
        if (subDistrictIdsInDistrict) return subDistrictIdsInDistrict.has(feature.properties.subdistrict_id)
        return true
      })
      .map((feature) => feature.properties.id)
    return new Set(ids)
  }, [opsPoints, districtId, subDistrictId, isWholeCity])

  // Combines (AND) with the open-space type chips.
  const visibleOpsPoints = useMemo(() => {
    const features = opsPoints.features.filter(
      (feature) =>
        visibleByAreaIdSet.has(feature.properties.id) && (selectedType === 'all' || feature.properties.ops_type === selectedType),
    )
    return { ...opsPoints, features }
  }, [opsPoints, visibleByAreaIdSet, selectedType])

  // The district/sub-district boundary currently selected — highlighted on
  // the map regardless of the boundary-toggle state.
  const highlightFeature = useMemo(() => {
    if (subDistrictId !== 'all') return getSubDistrictFeature(subDistrictId)
    if (districtId !== 'all') return getDistrictFeature(districtId)
    return undefined
  }, [districtId, subDistrictId])

  // When a sub-district is selected, its parent district's own (normal navy,
  // not red) outline is always shown too — regardless of the district-
  // boundaries toggle — so both levels stay legible at once.
  const highlightParentDistrictFeature = useMemo(
    () => (subDistrictId !== 'all' ? getDistrictFeature(districtId) : undefined),
    [districtId, subDistrictId],
  )

  // One place for "which park, and are we just previewing it or zoomed into
  // its service area" — savedView is only ever set going into 'zoomed' and
  // only ever read coming back out of it, so manual panning/zooming while
  // zoomed can't drift it.
  const [selection, setSelection] = useState<OpsSelection | null>(null)
  const [analysisVisibility, setAnalysisVisibility] = useState({ network: true, serviceArea: true })

  const selectedOpsId = selection?.opsId
  const selectedOpsFeature = useMemo(
    () => (selectedOpsId ? opsPoints.features.find((feature) => feature.properties.id === selectedOpsId) : undefined),
    [opsPoints, selectedOpsId],
  )
  const selectedOpsAnalysis = useOpsAnalysis(selectedOpsId, year)
  const selectedSubDistrict = selectedOpsFeature && getSubDistrictFeature(selectedOpsFeature.properties.subdistrict_id)
  const selectedDistrict = selectedSubDistrict && getDistrictFeature(selectedSubDistrict.properties.district_id)
  const isZoomedIn = selection?.mode === 'zoomed'

  // Re-styles every OPS circle marker in place (via GeoJSON.setStyle) rather
  // than rebuilding the 300-point layer — the `data`/`pointToLayer` props
  // only apply once, at creation, but `style` is reactive. Points the area/
  // type filters exclude are styled invisible (radius 0) rather than
  // removed from `data`, for the same reason: removing them would need a
  // remount, which would also reset every marker's selection highlight.
  const visibleOpsIdSet = useMemo(
    () => new Set(visibleOpsPoints.features.map((feature) => feature.properties.id)),
    [visibleOpsPoints],
  )
  // Zoomed-in layers, loaded for the viewport only.
  const detailZoom = zoom >= DETAIL_LAYER_MIN_ZOOM
  const roadsOn = layerState['street-network']
  const populationOn = layerState['population']
  const roads = useViewportLayer<ApiViewportCollection<LineString | MultiLineString, { road_id: number }>>('roads', {}, viewport, roadsOn && detailZoom)
  const populationGrid = useViewportLayer<ApiViewportCollection<Polygon | MultiPolygon, { pop_grid_id: number; adjusted_population: number }>>(
    'population-grid',
    { year },
    viewport,
    populationOn && detailZoom,
  )
  const opsPolygonZoom = layerState['open-spaces'] && zoom >= OPS_POLYGON_MIN_ZOOM
  const opsPolygons = useViewportLayer<ApiViewportCollection<Polygon | MultiPolygon, { ops_id: number; ops_type: OpsType }>>(
    'ops-polygons',
    { year },
    viewport,
    opsPolygonZoom,
  )
  // At zoom >= 15 parks are drawn as their polygons; a marker stays only for
  // parks too small to click as a polygon (under ~8 px across at this zoom),
  // so every OPS remains clickable.
  const showOpsPolygons = opsPolygonZoom && opsPolygons.data !== null
  const smallOpsMaxAreaSqm = (8 * metersPerPixel(zoom)) ** 2

  const opsPointStyle = useMemo(
    () => (feature?: Feature<GeometryObject, OpsPointProperties>) => {
      if (!feature) return {}
      const hidden = { radius: 0, weight: 0, fillOpacity: 0, opacity: 0 }
      if (!visibleOpsIdSet.has(feature.properties.id)) return hidden
      const selected = feature.properties.id === selectedOpsId
      if (showOpsPolygons) {
        if (feature.properties.area_sqm >= smallOpsMaxAreaSqm) return hidden
        return { ...getOpsPointStyle(feature.properties.ops_type, feature.properties.area_sqm, selected), radius: mapStyle.opsPoint.minRadius }
      }
      return getOpsPointStyle(feature.properties.ops_type, feature.properties.area_sqm, selected)
    },
    [selectedOpsId, visibleOpsIdSet, showOpsPolygons, smallOpsMaxAreaSqm],
  )
  const opsPolygonStyle = useMemo(
    () => (feature?: Feature<GeometryObject, { ops_id: number; ops_type: OpsType }>) => {
      if (!feature) return {}
      // Filtered-out parks: no fill and no stroke, so they're neither drawn nor clickable.
      if (!visibleOpsIdSet.has(String(feature.properties.ops_id))) return { fill: false, stroke: false }
      return getOpsPolygonStyle(feature.properties.ops_type, String(feature.properties.ops_id) === selectedOpsId)
    },
    [selectedOpsId, visibleOpsIdSet],
  )
  const opsPolygonHaloStyle = useMemo(
    () => (feature?: Feature<GeometryObject, { ops_id: number }>) =>
      feature && visibleOpsIdSet.has(String(feature.properties.ops_id)) ? getOpsPolygonHaloStyle() : { stroke: false, fill: false },
    [visibleOpsIdSet],
  )

  // "400 m service areas": the year's service areas (one fetch per year), of
  // which only the currently visible parks' are combined into one
  // MultiPolygon, so it's a single layer.
  const serviceAreasById = useServiceAreasById(year, layerState['service-areas'])
  const allServiceAreas = useMemo<MultiPolygon | null>(() => {
    if (!layerState['service-areas']) return null
    const polygons = visibleOpsPoints.features.flatMap((feature) => serviceAreasById?.get(feature.properties.id)?.coordinates ?? [])
    if (polygons.length === 0) return null
    return { type: 'MultiPolygon', coordinates: polygons }
  }, [layerState, visibleOpsPoints, serviceAreasById])

  // Clicking a park only ever opens it in preview — it never moves the map.
  // If a different park was zoomed in, that view gets restored first so its
  // layers/padding don't linger under the newly selected park.
  function selectOps(id: string) {
    if (selection?.mode === 'zoomed' && selection.savedView) {
      mapRef.current?.setView(selection.savedView.center, selection.savedView.zoom)
    }
    setSelection({ opsId: id, mode: 'preview', savedView: null })
  }

  // The only way into 'zoomed': saves the view that was current right
  // before fitting to the service area, so it can be restored later.
  function handleZoomToServiceArea() {
    if (!selection || !selectedOpsAnalysis || !mapRef.current) return
    const currentMap = mapRef.current
    const savedView: SavedView = { center: currentMap.getCenter(), zoom: currentMap.getZoom() }
    const latLngs = selectedOpsAnalysis.serviceArea.coordinates.flat(2).map(([lon, lat]) => [lat, lon] as LatLngTuple)
    currentMap.fitBounds(latLngs, getAnalysisFitBoundsOptions(isNarrowMapArea))
    setAnalysisVisibility({ network: true, serviceArea: true })
    setSelection({ opsId: selection.opsId, mode: 'zoomed', savedView })
  }

  // Shared by the ×, Esc, and empty-map-click paths. Leaving 'zoomed' flies
  // back to the saved view and drops to 'preview' for the same park (so a
  // second close fully clears it); leaving 'preview' clears the selection.
  const closeOrExitZoom = useCallback(() => {
    if (!selection) return
    if (selection.mode === 'zoomed' && selection.savedView) {
      mapRef.current?.flyTo(selection.savedView.center, selection.savedView.zoom, { duration: 0.6 })
      setSelection({ opsId: selection.opsId, mode: 'preview', savedView: null })
    } else {
      setSelection(null)
    }
  }, [selection])

  // Mirrors `selection` for the area-fit effect below, which deliberately
  // doesn't list `selection` as a dependency (it must NOT re-fit the map
  // just because a park was selected/deselected — only when the area filter
  // itself changes) but still needs the current value when it does run.
  const selectionRef = useRef<OpsSelection | null>(null)
  useEffect(() => {
    selectionRef.current = selection
  }, [selection])

  // Changing the district/sub-district filter always re-fits the map to the
  // newly selected area (Bangkok outline for "all"). If that also drops the
  // selected park, the selection is cleared outright — the fit below is the
  // only camera move needed, no separate saved-view restore. Otherwise,
  // being zoomed in is dropped back to preview (the new area fit replaces
  // that view). Reads `selection` via the ref above rather than listing it
  // as a dependency — this must fire only when the area filter changes.
  // visibleByAreaIdSet also changes with the year (the OPS open that year),
  // so the camera is only re-fitted when the area itself changed — a year
  // change keeps the current view (and zoom) and just drops a selected park
  // that didn't exist that year.
  const fittedAreaRef = useRef<string | null>(null)
  useEffect(() => {
    if (!map) return
    const areaKey = `${districtId}/${subDistrictId}`
    const areaChanged = fittedAreaRef.current !== areaKey
    const current = selectionRef.current
    if (current) {
      if (!visibleByAreaIdSet.has(current.opsId)) {
        setSelection(null)
      } else if (areaChanged && current.mode === 'zoomed') {
        setSelection({ opsId: current.opsId, mode: 'preview', savedView: null })
      }
    }
    if (!areaChanged) return
    fittedAreaRef.current = areaKey
    map.fitBounds(getAreaFitLatLngs(districtId, subDistrictId), { padding: [40, 40] })
  }, [map, districtId, subDistrictId, visibleByAreaIdSet])

  // Changing the open-space type filter closes the card the normal way
  // (restoring the saved view if it was zoomed in) when it alone drops the
  // selected park — i.e. the park is still within the current area, just
  // not this type. Area-driven drops are handled above instead, since
  // those also need to move the camera to the new area rather than restore
  // the old one.
  useEffect(() => {
    const current = selectionRef.current
    if (!current) return
    if (!visibleByAreaIdSet.has(current.opsId) || visibleOpsIdSet.has(current.opsId)) return
    if (current.mode === 'zoomed' && current.savedView) {
      mapRef.current?.flyTo(current.savedView.center, current.savedView.zoom, { duration: 0.6 })
    }
    setSelection(null)
  }, [visibleOpsIdSet, visibleByAreaIdSet])

  // Resizes the map whenever its wrapper's box changes size — covers both
  // the left/right SidePanel collapse transitions and plain window resizes —
  // and tracks its width, which decides whether the analysis card docks to
  // the top-right corner or the bottom as a sheet.
  useEffect(() => {
    const wrapperEl = mapWrapperRef.current
    if (!map || !wrapperEl) return
    const resizeObserver = new ResizeObserver((entries) => {
      map.invalidateSize()
      setMapAreaWidth(entries[0].contentRect.width)
    })
    resizeObserver.observe(wrapperEl)
    return () => resizeObserver.disconnect()
  }, [map])

  // Escape closes the card (or exits 'zoomed' back to 'preview').
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') closeOrExitZoom()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [closeOrExitZoom])

  function handleZoomIn() {
    mapRef.current?.zoomIn()
  }

  function handleZoomOut() {
    mapRef.current?.zoomOut()
  }

  function handleResetView() {
    mapRef.current?.setView(BANGKOK_CENTER, BANGKOK_ZOOM)
  }

  // "All districts" → Bangkok-wide; a sub-district if one's picked, else the
  // district if one's picked, else Bangkok again.
  const focusAreaId = isWholeCity ? BANGKOK_AREA_ID : subDistrictId !== 'all' ? subDistrictId : districtId
  const focusMeta = getAreaMeta(focusAreaId, language)
  const focusRow = getAreaRow(focusAreaId, year, language)
  const focusHasAnyData = areaHasAnyData(focusAreaId)
  const trendSeries = getMetricSeries(focusAreaId, 'access_pct')
  const nearby = useNearbySpaces(subDistrictId !== 'all' && !isWholeCity ? focusAreaId : null, year)

  // mapLayers.ts only carries a stable id per layer — the shown label always
  // comes from strings.ts, so it switches with the language.
  const layerLabels: Record<string, string> = {
    'open-spaces': t.map.layers.openSpaces,
    'service-areas': t.map.layers.serviceAreas,
    'district-boundaries': t.map.layers.districtBoundaries,
    'subdistrict-boundaries': t.map.layers.subdistrictBoundaries,
    'street-network': t.map.layers.streetNetwork,
    population: t.map.layers.population,
  }

  const districtLayer = mapLayers.find((layer) => layer.id === 'district-boundaries')
  const subDistrictLayer = mapLayers.find((layer) => layer.id === 'subdistrict-boundaries')
  const openSpacesLayer = mapLayers.find((layer) => layer.id === 'open-spaces')
  const serviceAreasLayer = mapLayers.find((layer) => layer.id === 'service-areas')

  // Only what's actually drawn right now — not just what's toggled on, so
  // e.g. a service-areas toggle with zero visible points doesn't still list
  // a swatch for nothing.
  const showOpsSizeLegend = layerState['open-spaces'] && visibleOpsPoints.features.length > 0

  // A short status line under a layer's toggle: why it isn't drawn yet.
  function layerHint(layerId: string): string | null {
    if (layerId === 'street-network' && roadsOn) {
      if (!detailZoom) return t.map.zoomInRoads
      if (roads.data?.truncated) return t.map.layerTruncated
    }
    if (layerId === 'population' && populationOn) {
      if (!detailZoom) return t.map.zoomInPopulation
      if (populationGrid.data?.truncated) return t.map.layerTruncated
    }
    if (layerId === 'street-network' && roadsOn && roads.error) return t.common.apiErrorTitle
    if (layerId === 'population' && populationOn && populationGrid.error) return t.common.apiErrorTitle
    return null
  }

  const legendRows: { id: string; label: string; swatch: ReactNode }[] = []
  if (showOpsSizeLegend && openSpacesLayer) {
    legendRows.push({ id: 'open-spaces', label: layerLabels[openSpacesLayer.id], swatch: <OpsTypeSwatch /> })
  }
  const zoomedServiceAreaVisible = isZoomedIn && selectedOpsAnalysis && analysisVisibility.serviceArea
  if ((allServiceAreas || zoomedServiceAreaVisible) && serviceAreasLayer) {
    legendRows.push({ id: 'service-areas', label: layerLabels[serviceAreasLayer.id], swatch: <StyleSwatch style={getAllServiceAreasStyle()} /> })
  }
  if (layerState['district-boundaries'] && districtLayer) {
    legendRows.push({
      id: 'district-boundaries',
      label: layerLabels[districtLayer.id],
      swatch: (
        <StyleSwatch
          background={mapStyle.swatchChipBackground[currentBasemap]}
          style={
            isGisBasemap
              ? {
                  color: mapStyle.district.color,
                  weight: mapStyle.district.weight,
                  fill: true,
                  fillColor: mapStyle.district.fillColor,
                  fillOpacity: mapStyle.district.fillOpacity,
                }
              : getDistrictOutlineStyle(currentBasemap)
          }
        />
      ),
    })
  }
  if (layerState['subdistrict-boundaries'] && subDistrictLayer) {
    legendRows.push({
      id: 'subdistrict-boundaries',
      label: layerLabels[subDistrictLayer.id],
      swatch: <StyleSwatch background={mapStyle.swatchChipBackground[currentBasemap]} style={getSubDistrictStyle(currentBasemap)} />,
    })
  }
  if (isZoomedIn && selectedOpsAnalysis && analysisVisibility.network) {
    legendRows.push({ id: 'network', label: t.map.networkLegendLabel, swatch: <StyleSwatch style={getNetworkStyle()} /> })
  }
  const showEntrances = layerState['open-spaces'] && !!selectedOpsAnalysis && selectedOpsAnalysis.entrances.features.length > 0
  if (showEntrances) {
    legendRows.push({ id: 'entrance', label: t.map.entranceLegendLabel, swatch: <EntranceSwatch /> })
  }
  // Only layers that are on AND drawn at this zoom appear in the legend.
  const roadsDrawn = roadsOn && detailZoom && !!roads.data && roads.data.features.length > 0
  if (roadsDrawn) {
    legendRows.push({
      id: 'roads',
      label: t.map.roadLegendLabel,
      swatch: <StyleSwatch background={mapStyle.swatchChipBackground[currentBasemap]} style={roadStyleByBasemap[currentBasemap]} />,
    })
  }
  const populationDrawn = populationOn && detailZoom && !!populationGrid.data && populationGrid.data.features.length > 0
  if (highlightFeature) {
    legendRows.push({
      id: 'selected-area',
      label: t.map.selectedAreaLegendLabel,
      swatch: <StyleSwatch background={mapStyle.swatchChipBackground[currentBasemap]} style={getSelectionStyle()} />,
    })
  }

  return (
    <div className="flex min-h-0 flex-1">
      <SidePanel title={t.map.filtersTitle} collapsed={leftCollapsed} onToggleCollapse={() => setLeftCollapsed((v) => !v)}>
        <div className="mb-6">
          <SectionTitle>{t.map.layersSectionTitle}</SectionTitle>
          {mapLayers
            .filter((layer) => layer.enabled)
            .map((layer) => (
              <div key={layer.id} className="flex flex-wrap items-center justify-between gap-y-1 py-[7px]">
                <span className="flex items-center gap-2.5 text-[13.5px] text-ink">
                  <LayerSwatch layerId={layer.id} basemap={currentBasemap} />
                  {layerLabels[layer.id]}
                </span>
                <Toggle
                  checked={layerState[layer.id]}
                  onChange={(checked) => setLayerState((current) => ({ ...current, [layer.id]: checked }))}
                  label={layerLabels[layer.id]}
                />
                {layerHint(layer.id) && <p className="basis-full pl-[26px] text-[11.5px] text-slate">{layerHint(layer.id)}</p>}
              </div>
            ))}
        </div>

        <div>
          <SectionTitle>{t.map.filtersSectionTitle}</SectionTitle>

          <div className="mb-3.5">
            <FieldLabel>{t.map.openSpaceTypeLabel}</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {opsTypeFilterValues.map((value) => (
                <Chip
                  key={value}
                  label={t.map.opsTypes[value]}
                  selected={selectedType === value}
                  onSelect={() => setSelectedType(value)}
                  swatchColor={value === 'all' ? undefined : getOpsTypeColor(value)}
                />
              ))}
            </div>
          </div>

          <div className="mb-3.5">
            <Select
              label={t.map.districtLabel}
              options={districtOptions}
              value={districtId}
              onChange={(event) => setDistrictId(event.target.value)}
            />
          </div>

          <div className="mb-3.5">
            <Select
              label={t.filters.subDistrict}
              options={subDistrictOptions}
              value={subDistrictId}
              onChange={(event) => setSubDistrictId(event.target.value)}
              disabled={isWholeCity}
            />
          </div>

          <div>
            <FieldLabel>{t.filters.year}</FieldLabel>
            <YearSelect years={years} value={year} onChange={setYear} formatOption={(y) => formatYear(y, language)} />
          </div>
        </div>
      </SidePanel>

      <div className="relative flex-1 bg-card">
        {/* isolate pins Leaflet's own pane/control z-indexes (200-1000) inside
            this box, so they can never out-stack the overlay sibling below. */}
        <div ref={mapWrapperRef} className="relative isolate z-0 h-full w-full">
          <MapContainer
            ref={mapRef}
            center={BANGKOK_CENTER}
            zoom={BANGKOK_ZOOM}
            minZoom={MAP_MIN_ZOOM}
            maxZoom={MAP_MAX_ZOOM}
            maxBounds={BANGKOK_MAX_BOUNDS}
            maxBoundsViscosity={MAX_BOUNDS_VISCOSITY}
            zoomControl={false}
            scrollWheelZoom
            doubleClickZoom
            touchZoom
            preferCanvas
            className={isGisBasemap ? 'h-full w-full bg-white' : 'h-full w-full'}
            // Read by the .leaflet-tile-pane rule in index.css — keeps the
            // actual filter values here with the rest of the basemap tokens
            // instead of hand-picked numbers in a CSS file.
            style={{ '--map-tile-filter': mapStyle.tileFilter[currentBasemap] } as CSSProperties}
          >
            {/* key forces a clean remount on basemap change, so the tile URL and attribution always swap together. */}
            {activeBasemap.tileUrl && (
              <TileLayer key={activeBasemap.value} url={activeBasemap.tileUrl} attribution={activeBasemap.attribution} />
            )}

            {/* Each layer gets its own always-mounted Pane with a fixed
                z-index, so bottom-to-top order (sub-district fill, service
                area, district outline, network lines, highlight, OPS points)
                holds no matter what sequence the toggles/selection are
                flipped in — only the Panes' children mount or unmount, never
                the Panes themselves. The district layer is split in two: its
                fill-only stand-in (when sub-district boundaries are off)
                sits at the same low tier as the sub-district fill, so its
                opaque gold doesn't cover the service-area/network layers
                above; its boundary line sits at the higher "district
                outline" tier.
                ops-pane is deliberately the ONLY interactive pane, and the
                topmost one: every other pane here gets pointer-events: none
                on its container, so its canvas (preferCanvas gives each pane
                its own full-map-size canvas, drawn on or not) never
                intercepts a click meant for an OPS point beneath it — the
                corresponding `interactive: false` on each layer's style is
                belt-and-suspenders for Leaflet's own hit-testing, but
                pointer-events is what actually makes the click fall through
                to the pane below at the browser level. */}
            <Pane name="subdistrict-pane" style={{ zIndex: 401, pointerEvents: 'none' }}>
              {layerState['subdistrict-boundaries'] && (
                <GeoJSON data={mapData.subDistricts} style={getSubDistrictStyle(currentBasemap)} />
              )}
              {isGisBasemap && layerState['district-boundaries'] && !layerState['subdistrict-boundaries'] && (
                <GeoJSON data={mapData.districts} style={getDistrictFillOnlyStyle()} />
              )}
            </Pane>

            <Pane name="population-pane" style={{ zIndex: 402, pointerEvents: 'none' }}>
              {populationOn && detailZoom && populationGrid.data && (
                <GeoJSON
                  key={`pop-${populationGrid.key}`}
                  data={populationGrid.data}
                  style={(feature) => getPopulationCellStyle(feature?.properties.adjusted_population ?? 0)}
                />
              )}
            </Pane>

            <Pane name="all-service-areas-pane" style={{ zIndex: 403, pointerEvents: 'none' }}>
              {allServiceAreas && (
                // Keyed by the actual filter values (not e.g. a point count,
                // which two different same-size filtered sets could share)
                // so GeoJSON's otherwise-inert `data` prop remounts whenever
                // the visible set actually changes.
                <GeoJSON key={`${visibleOpsFilterKey}-${opsPointsKey}-${serviceAreasById ? 'api' : 'local'}`} data={allServiceAreas} style={getAllServiceAreasStyle()} />
              )}
            </Pane>

            <Pane name="service-area-pane" style={{ zIndex: 404, pointerEvents: 'none' }}>
              {isZoomedIn && selectedOpsAnalysis && analysisVisibility.serviceArea && (
                // Keyed by analysis id: GeoJSON's `data` prop only applies at
                // creation, so switching parks needs a clean remount to pick
                // up the new geometry.
                <GeoJSON key={selectedOpsAnalysis.analysis_id} data={selectedOpsAnalysis.serviceArea} style={getServiceAreaStyle()} />
              )}
            </Pane>

            <Pane name="roads-pane" style={{ zIndex: 405, pointerEvents: 'none' }}>
              {roadsOn && detailZoom && roads.data && (
                <GeoJSON key={`roads-${roads.key}-${currentBasemap}`} data={roads.data} style={roadStyleByBasemap[currentBasemap]} />
              )}
            </Pane>

            <Pane name="district-pane" style={{ zIndex: 406, pointerEvents: 'none' }}>
              {layerState['district-boundaries'] && districtHaloStyle && <GeoJSON data={mapData.districts} style={districtHaloStyle} />}
              {layerState['district-boundaries'] && <GeoJSON data={mapData.districts} style={getDistrictOutlineStyle(currentBasemap)} />}
            </Pane>

            <Pane name="network-pane" style={{ zIndex: 407, pointerEvents: 'none' }}>
              {isZoomedIn && selectedOpsAnalysis && analysisVisibility.network && (
                <GeoJSON key={selectedOpsAnalysis.analysis_id} data={selectedOpsAnalysis.network} style={getNetworkStyle()} />
              )}
            </Pane>

            <Pane name="highlight-pane" style={{ zIndex: 408, pointerEvents: 'none' }}>
              {highlightParentDistrictFeature && districtHaloStyle && (
                <GeoJSON key={`parent-halo-${highlightParentDistrictFeature.properties.id}`} data={highlightParentDistrictFeature} style={districtHaloStyle} />
              )}
              {highlightParentDistrictFeature && (
                <GeoJSON
                  key={`parent-${highlightParentDistrictFeature.properties.id}`}
                  data={highlightParentDistrictFeature}
                  style={getDistrictOutlineStyle(currentBasemap)}
                />
              )}
              {highlightFeature && (
                <>
                  <GeoJSON key={`${highlightFeature.properties.id}-halo`} data={highlightFeature} style={getSelectionHaloStyle()} />
                  <GeoJSON key={highlightFeature.properties.id} data={highlightFeature} style={getSelectionStyle()} />
                </>
              )}
            </Pane>

            {/* OPS polygons (zoom >= 15) and markers are the only interactive map
                layers. They share one pane: each pane is its own canvas, and only
                the top canvas receives clicks, so polygons in a pane below the
                markers could never be clicked. Polygons are added first, so they
                draw under the markers. */}
            <Pane name="ops-pane" style={{ zIndex: 410 }}>
              {showOpsPolygons && opsPolygons.data && (
                <>
                  <GeoJSON key={`ops-halo-${opsPolygons.key}`} data={opsPolygons.data} style={opsPolygonHaloStyle} interactive={false} />
                  <GeoJSON
                    key={`ops-poly-${opsPolygons.key}`}
                    data={opsPolygons.data}
                    style={opsPolygonStyle}
                    eventHandlers={{
                      click: (event) => {
                        const feature = event.propagatedFrom?.feature as Feature<GeometryObject, { ops_id: number }> | undefined
                        const id = feature ? String(feature.properties.ops_id) : null
                        if (id && visibleOpsIdSet.has(id)) selectOps(id)
                      },
                    }}
                  />
                </>
              )}
              {layerState['open-spaces'] && (
                <GeoJSON
                  // The set of OPS changes with the year, and
                  // `data` only applies at creation — remount when it does.
                  key={opsPointsKey}
                  data={opsPoints}
                  style={opsPointStyle}
                  pointToLayer={(feature, latlng) =>
                    // A custom pointToLayer bypasses the GeoJSON layer's own pane option, so
                    // the target pane has to be set explicitly here too, or these fall back
                    // to the default overlayPane and render below the fills above them.
                    // bubblingMouseEvents: false keeps a marker click from also reaching the
                    // map's own click handler, which would immediately clear the selection.
                    circleMarker(latlng, {
                      ...getOpsPointStyle(feature.properties.ops_type, feature.properties.area_sqm, false),
                      pane: 'ops-pane',
                      bubblingMouseEvents: false,
                    })
                  }
                  eventHandlers={{
                    click: (event) => {
                      const feature = event.propagatedFrom?.feature as Feature<Point, OpsPointProperties> | undefined
                      if (feature && visibleOpsIdSet.has(feature.properties.id)) selectOps(feature.properties.id)
                    },
                  }}
                />
              )}
            </Pane>

            {/* Drawn above even ops-pane so a label is never hidden under a
                fill or line — harmless to its interactivity, since every
                label here has pointer-events: none and doesn't intercept
                clicks meant for the OPS points beneath it. */}
            <Pane name="entrance-pane" style={{ zIndex: 411, pointerEvents: 'none' }}>
              {showEntrances && selectedOpsAnalysis && (
                <GeoJSON
                  key={`entrances-${selectedOpsAnalysis.analysis_id}`}
                  data={selectedOpsAnalysis.entrances}
                  pointToLayer={(_feature, latlng) => circleMarker(latlng, { ...entranceStyle, pane: 'entrance-pane' })}
                />
              )}
            </Pane>

            <Pane name="labels-pane" style={{ zIndex: 412, pointerEvents: 'none' }}>
              <AreaLabels
                districts={mapData.districts}
                subDistricts={mapData.subDistricts}
                showDistricts={layerState['district-boundaries']}
                showSubDistricts={layerState['subdistrict-boundaries']}
                language={language}
                basemap={currentBasemap}
              />
            </Pane>

            <ScaleControl position="bottomright" imperial={false} />

            <MapEventBridge onReady={setMap} onClick={closeOrExitZoom} onViewportChange={setViewport} />
          </MapContainer>
        </div>

        {/* Sits above the map's stacking context; pointer-events-none here
            (restored per-control below) so empty space still lets drags/
            scroll-zoom reach the map underneath. */}
        <div className="pointer-events-none absolute inset-0 z-10">
          {/* Basemap switcher and zoom controls share this top-left stack so
              the top-right corner stays free for the docked analysis card. */}
          <div className="pointer-events-auto absolute left-5 top-5 flex flex-col items-start gap-2">
            <SegmentedControl
              value={basemap}
              onChange={setBasemap}
              options={basemapSegmentOptions}
              className="w-auto select-none shadow-card"
              fitContent
            />

            <div className="flex select-none flex-col overflow-hidden rounded-[9px] border border-line bg-white shadow-card">
              <button
                type="button"
                aria-label={t.common.zoomIn}
                onClick={handleZoomIn}
                className="flex h-9 w-9 items-center justify-center border-b border-line text-ink"
              >
                <PlusIcon />
              </button>
              <button
                type="button"
                aria-label={t.common.zoomOut}
                onClick={handleZoomOut}
                className="flex h-9 w-9 items-center justify-center text-ink"
              >
                <MinusIcon />
              </button>
            </div>
            <button
              type="button"
              aria-label={t.common.resetView}
              onClick={handleResetView}
              className="flex h-9 w-9 select-none items-center justify-center rounded-[9px] border border-line bg-white text-ink shadow-card"
            >
              <FitIcon />
            </button>
          </div>

          {opsPointsError && (
            <div
              role="alert"
              className="pointer-events-auto absolute left-1/2 top-5 w-[320px] -translate-x-1/2 rounded-xl border border-accent-500/40 bg-card p-3.5 text-center shadow-card-lg"
            >
              <p className="text-[13px] font-semibold text-ink">{t.common.apiErrorTitle}</p>
              <p className="mt-0.5 text-[12px] text-slate">{t.common.apiErrorBody}</p>
              <Button variant="secondary" className="mt-2.5 h-9" onClick={retryOpsPoints}>
                {t.common.retry}
              </Button>
            </div>
          )}

          {(legendRows.length > 0 || populationDrawn) && (
            <div className="pointer-events-auto absolute bottom-5 left-5">
              <MapLegendCard
                title={t.map.activeLayersLegendTitle}
                rows={legendRows}
                extra={
                  <>
                    {populationDrawn && <PopulationLegend title={t.map.populationLegendTitle} />}
                    {showOpsSizeLegend && !showOpsPolygons && <OpsSizeLegend label={t.map.sizeLegendLabel} language={language} />}
                  </>
                }
              />
            </div>
          )}

          {selectedOpsFeature && selectedOpsAnalysis && (
            <div
              className={`pointer-events-auto absolute overflow-y-auto rounded-xl bg-card shadow-card-lg ${
                isNarrowMapArea
                  ? 'inset-x-3 bottom-3 max-h-[70%]'
                  : 'right-5 top-5 w-[280px] max-h-[calc(100%-40px)]'
              }`}
            >
              <OpsPopupCard
                point={selectedOpsFeature}
                analysis={selectedOpsAnalysis}
                typeLabel={t.map.opsTypes[selectedOpsFeature.properties.ops_type]}
                subDistrictName={
                  selectedSubDistrict && localizedName(selectedSubDistrict.properties.name, selectedSubDistrict.properties.name_th, language)
                }
                districtName={selectedDistrict && localizedName(selectedDistrict.properties.name, selectedDistrict.properties.name_th, language)}
                mode={isZoomedIn ? 'zoomed' : 'preview'}
                visibility={analysisVisibility}
                t={t}
                language={language}
                onToggleVisibility={(key) => setAnalysisVisibility((current) => ({ ...current, [key]: !current[key] }))}
                onZoomToServiceArea={handleZoomToServiceArea}
                onClose={closeOrExitZoom}
              />
            </div>
          )}
        </div>
      </div>

      <SidePanel
        title={t.map.areaDetailsTitle}
        side="right"
        width={380}
        collapsed={rightCollapsed}
        onToggleCollapse={() => setRightCollapsed((v) => !v)}
        footer={
          <>
            <Button variant="primary" fullWidth icon={<PlusIcon />}>
              {t.map.addToComparison}
            </Button>
            <p className="mt-2 text-center text-[10.5px] text-mist">{t.common.dataSourceTag}</p>
          </>
        }
      >
        {subDistrictId !== 'all' && !isWholeCity && (
          <p className="mb-1 text-[11.5px] font-semibold text-slate">
            {focusMeta?.parentName} <span className="text-mist">›</span> {focusMeta?.name}
          </p>
        )}
        <h2 className="text-xl font-bold text-ink">{isWholeCity ? t.map.bangkokLabel : focusMeta?.name}</h2>
        <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-green-100 px-2.5 py-1 text-[11px] font-bold text-green-800">
          <GridIcon />
          {isWholeCity ? t.adminLevel.bangkokLevel : subDistrictId !== 'all' ? t.adminLevel.subDistrictLevel : t.adminLevel.districtLevel}
        </span>

        {!focusRow ? (
          <DataStateNotice year={year} className="mt-[18px]" />
        ) : (
          <>
            <div className="mt-[18px] flex items-center gap-[18px]">
              <DonutChart percent={focusRow.access_pct} centerLabel={formatPct(focusRow.access_pct)} subLabel={t.map.ofResidents} />
              <p className="text-[12.5px] leading-[1.5] text-slate">{t.map.accessibilityDescription}</p>
            </div>

            <div className="mt-3.5 flex gap-2.5">
              <StatBox value={Math.round(focusRow.population_with_access)} label={t.map.coveredLabel} dotColor="var(--color-green-600)" />
              <StatBox
                value={Math.round(focusRow.total_population - focusRow.population_with_access)}
                label={t.map.notCoveredLabel}
                dotColor="var(--color-accent-500)"
              />
            </div>

            <div className="mt-[18px]">
              <SectionTitle>{t.map.sdgSectionTitle}</SectionTitle>
              <ProgressBar
                label={t.map.openSpaceShareLabel}
                valueLabel={formatPct(focusRow.share_ops_pct, PCT_DECIMALS.share_ops_pct)}
                value={focusRow.share_ops_pct}
              />
            </div>
          </>
        )}

        {focusHasAnyData && (
          <div className="mt-[18px]">
            <SectionTitle>{fillYearRange(t.map.trendSectionTitle, language)}</SectionTitle>
            <TrendLine points={trendSeries} highlightYears={[year]} language={language} noDataLabel={t.common.noData} />
          </div>
        )}

        <div className="mt-[18px]">
          <SectionTitle>{t.map.nearbySectionTitle}</SectionTitle>
          {subDistrictId === 'all' ? (
            <p className="rounded-lg border border-dashed border-line-2 p-3 text-center text-[12px] text-slate">{t.map.nearbySpacesHint}</p>
          ) : nearby.loading ? (
            <p className="p-3 text-center text-[12px] text-slate">{t.common.loading}</p>
          ) : (
            nearby.spaces.map((space) => (
            <div key={space.id} className="flex items-center gap-2.5 border-t border-line py-[9px] first:border-t-0">
              <span
                className="h-3 w-3 flex-none rounded-full"
                style={{ background: getOpsTypeColor(space.type) }}
                aria-hidden="true"
              />
              <div>
                <div className="text-[13px] font-semibold text-ink">{localizedName(space.name, space.name_th, language)}</div>
                <div className="text-[11px] text-slate">{t.map.opsTypes[space.type]}</div>
              </div>
              <span className="ml-auto rounded-full bg-green-50 px-2 py-[3px] text-[11.5px] font-semibold text-green-700">
                {Math.round(space.distanceM).toLocaleString()} {t.common.meterUnit}
              </span>
            </div>
            ))
          )}
        </div>
      </SidePanel>
    </div>
  )
}

function labelIcon(text: string, tier: 'district' | 'sub-district', basemap: BasemapKey) {
  const fontSize = tier === 'district' ? 11.5 : 10
  const fontWeight = tier === 'district' ? 700 : 600
  const colors = mapStyle.labelByBasemap[basemap]
  const color = tier === 'district' ? colors.district : colors.subDistrict
  // The halo is a stack of text-shadows in the basemap's halo color rather
  // than a background box — keeps the label's own shape (no rectangle)
  // while staying readable: white-on-dark-shadow over the cream GIS fill
  // and OSM tiles, white-on-navy-shadow over Satellite imagery.
  const halo = [-1, 1].flatMap((dx) => [-1, 1].map((dy) => `${dx}px ${dy}px 1.5px ${colors.haloColor}`)).join(',') + `,0 0 3px ${colors.haloColor}`
  const html = `<span style="display:inline-block;transform:translate(-50%,-50%);white-space:nowrap;font-family:inherit;font-size:${fontSize}px;font-weight:${fontWeight};color:${color};text-shadow:${halo};">${escapeLabelText(text)}</span>`
  return divIcon({ html, className: '' })
}

type AreaFeature = Feature<MultiPolygon, { id: string; name: string; name_th: string; area_sqm: number }>
type LabelCandidate = { feature: AreaFeature; tier: 'district' | 'sub-district' }

/**
 * District/sub-district name labels — district names from zoom 11, sub-
 * district names from zoom 13 (each only while its own boundary layer is
 * toggled on), in the current UI language, non-interactive so they never
 * intercept a click meant for the map beneath them, colored for the current
 * basemap. Overlapping labels are resolved with a simple greedy placement:
 * every visible candidate is sorted by its area_sqm (largest first), then
 * placed only if its estimated text box doesn't overlap one already placed
 * — so a bigger area's name always wins a conflict, and previously-skipped
 * labels reappear once zooming in gives them (and their neighbors) more
 * screen space. Recomputed only on zoomend/moveend (not every drag frame),
 * since each candidate is projected into screen space to check it.
 */
function AreaLabels({
  districts,
  subDistricts,
  showDistricts,
  showSubDistricts,
  language,
  basemap,
}: {
  districts: FeatureCollection<MultiPolygon, { id: string; name: string; name_th: string; area_sqm: number }>
  subDistricts: FeatureCollection<MultiPolygon, { id: string; name: string; name_th: string; district_id: string; area_sqm: number }>
  showDistricts: boolean
  showSubDistricts: boolean
  language: Language
  basemap: BasemapKey
}) {
  // The state value itself is never read — forcing a re-render on
  // zoomend/moveend is all that's needed, since the placement below reads
  // the map's current zoom/projection directly on every render.
  const [, forceRecompute] = useState(0)
  const map = useMapEvents({
    zoomend: () => forceRecompute((v) => v + 1),
    moveend: () => forceRecompute((v) => v + 1),
  })

  const zoom = map.getZoom()
  const districtsVisible = showDistricts && zoom >= 11
  const subDistrictsVisible = showSubDistricts && zoom >= 13
  if (!districtsVisible && !subDistrictsVisible) return null

  function fitsOnScreen(feature: AreaFeature): boolean {
    const bounds = multiPolygonBounds(feature.geometry.coordinates)
    const topLeft = map.latLngToContainerPoint([bounds.maxLat, bounds.minLon])
    const bottomRight = map.latLngToContainerPoint([bounds.minLat, bounds.maxLon])
    return Math.abs(bottomRight.x - topLeft.x) >= MIN_LABEL_FOOTPRINT_PX && Math.abs(bottomRight.y - topLeft.y) >= MIN_LABEL_FOOTPRINT_PX
  }

  const candidates: LabelCandidate[] = [
    ...(districtsVisible ? districts.features.filter(fitsOnScreen).map((feature) => ({ feature, tier: 'district' as const })) : []),
    ...(subDistrictsVisible ? subDistricts.features.filter(fitsOnScreen).map((feature) => ({ feature, tier: 'sub-district' as const })) : []),
  ].sort((a, b) => b.feature.properties.area_sqm - a.feature.properties.area_sqm)

  const placedBoxes: LabelBox[] = []
  const markers = []
  for (const { feature, tier } of candidates) {
    const [lon, lat] = multiPolygonCentroid(feature.geometry.coordinates)
    const point = map.latLngToContainerPoint([lat, lon])
    const name = localizedName(feature.properties.name, feature.properties.name_th, language)
    const { width, height } = estimateLabelBox(name, tier === 'district' ? 11.5 : 10)
    const box: LabelBox = { x: point.x, y: point.y, width, height }
    if (placedBoxes.some((placed) => labelBoxesOverlap(placed, box))) continue
    placedBoxes.push(box)
    markers.push(<Marker key={feature.properties.id} position={[lat, lon]} interactive={false} icon={labelIcon(name, tier, basemap)} />)
  }

  return <>{markers}</>
}

/**
 * Renders nothing — just a place to call react-leaflet's map hooks, which
 * read the map instance from context rather than MapContainer's forwarded
 * ref (unlike the ref, context is already populated by the time a child here
 * renders, so this is the reliable way to reach the map from a mount-time
 * effect in the parent).
 */
const VIEWPORT_DEBOUNCE_MS = 250

function MapEventBridge({
  onReady,
  onClick,
  onViewportChange,
}: {
  onReady: (map: LeafletMap) => void
  onClick: () => void
  onViewportChange: (viewport: Viewport) => void
}) {
  const timerRef = useRef<number | null>(null)
  const report = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    // Debounced: a drag or a wheel zoom reports once it settles, not on every frame.
    timerRef.current = window.setTimeout(() => {
      const bounds = map.getBounds()
      onViewportChange({ bbox: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()], zoom: Math.round(map.getZoom()) })
    }, VIEWPORT_DEBOUNCE_MS)
  }
  const map = useMapEvents({ click: onClick, moveend: report, zoomend: report })

  useEffect(() => {
    onReady(map)
    const bounds = map.getBounds()
    onViewportChange({ bbox: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()], zoom: Math.round(map.getZoom()) })
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
    // Runs once per map instance; onViewportChange is a stable state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, onReady])

  return null
}

/** Ground metres per screen pixel at a zoom, at Bangkok's latitude (13.75°N). */
function metersPerPixel(zoom: number): number {
  return (156_543.03 * Math.cos((13.75 * Math.PI) / 180)) / 2 ** zoom
}

function EntranceSwatch() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r="4" fill={String(entranceStyle.fillColor)} stroke={String(entranceStyle.color)} strokeWidth={1.5} />
    </svg>
  )
}

/** Population-grid classes (people per cell), low to high. */
function PopulationLegend({ title }: { title: string }) {
  return (
    <div className="mt-2.5 border-t border-line pt-2.5">
      <p className="mb-1.5 text-[11px] font-semibold text-slate">{title}</p>
      <div className="flex flex-col gap-1">
        {populationClasses.map((c) => (
          <div key={c.label} className="flex items-center gap-2 text-[11px] text-slate">
            <span className="h-3 w-4 flex-none rounded-[2px] border border-black/10" style={{ background: c.color }} />
            {c.label}
          </div>
        ))}
      </div>
    </div>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="mb-2.5 text-[11px] font-bold uppercase tracking-[.6px] text-mist">{children}</div>
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <label className="mb-1.5 block text-xs font-semibold text-slate">{children}</label>
}

function StatBox({ value, label, dotColor }: { value: number; label: string; dotColor: string }) {
  return (
    <div className="flex-1 rounded-[10px] border border-line px-3 py-[11px]">
      <div className="text-lg font-bold leading-[1.15] text-ink tabular-nums">{value.toLocaleString()}</div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-slate">
        <span className="h-2 w-2 flex-none rounded-full" style={{ background: dotColor }} />
        {label}
      </div>
    </div>
  )
}

function formatKm(meters: number): string {
  return `${(meters / 1000).toFixed(2)} km`
}

type AnalysisVisibility = { network: boolean; serviceArea: boolean }
type OpsCardMode = 'preview' | 'zoomed'

function OpsPopupCard({
  point,
  analysis,
  typeLabel,
  subDistrictName,
  districtName,
  mode,
  visibility,
  onToggleVisibility,
  onZoomToServiceArea,
  onClose,
  t,
  language,
}: {
  point: Feature<Point, OpsPointProperties>
  analysis: OpsAnalysis
  typeLabel: string
  subDistrictName?: string
  districtName?: string
  mode: OpsCardMode
  visibility: AnalysisVisibility
  onToggleVisibility: (key: keyof AnalysisVisibility) => void
  onZoomToServiceArea: () => void
  onClose: () => void
  t: Strings
  language: Language
}) {
  const { properties } = point
  const isZoomed = mode === 'zoomed'
  return (
    <div className="w-full p-3.5">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-[14px] font-bold leading-tight text-ink">{localizedName(properties.name, properties.name_th, language)}</h3>
        <button
          type="button"
          aria-label={t.common.close}
          onClick={onClose}
          className="-mr-1 -mt-1 flex h-6 w-6 flex-none items-center justify-center rounded-full text-mist hover:bg-black/5 hover:text-ink"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="mt-1.5 flex items-center gap-1.5">
        <span
          className="inline-flex items-center rounded-full px-2 py-[3px] text-[10.5px] font-bold text-white"
          style={{ background: getOpsTypeColor(properties.ops_type) }}
        >
          {typeLabel}
        </span>
        {(districtName || subDistrictName) && (
          <span className="truncate text-[11px] text-slate">
            {districtName}
            {districtName && subDistrictName && <span className="text-mist"> › </span>}
            {subDistrictName}
          </span>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-line pt-2.5">
        <PopupStat label={t.map.opsCard.areaLabel} value={formatAreaSqm(properties.area_sqm, language)} />
        <PopupStat label={t.map.opsCard.openedLabel} value={formatYear(properties.opened_year, language)} />
      </div>

      <div className="mt-3 border-t border-line pt-1">
        <div className="flex items-center justify-between py-1.5">
          <div>
            <div className="text-[12px] font-semibold text-ink">{t.map.opsCard.networkLabel}</div>
            <div className="text-[11px] text-slate">
              {formatKm(analysis.networkLengthM)} {t.map.opsCard.withinLabel}
            </div>
          </div>
          {isZoomed && (
            <Toggle checked={visibility.network} onChange={() => onToggleVisibility('network')} label={t.map.opsCard.networkLabel} />
          )}
        </div>
        <div className="flex items-center justify-between py-1.5">
          <div>
            <div className="text-[12px] font-semibold text-ink">{t.map.opsCard.serviceAreaLabel}</div>
            <div className="text-[11px] text-slate">
              {formatAreaSqKm(analysis.serviceAreaSqm, language)} ·{' '}
              {analysis.populationCovered === null
                ? `— ${t.map.opsCard.coveredSuffix}`
                : `${Math.round(analysis.populationCovered).toLocaleString()} ${t.map.opsCard.coveredSuffix}`}
            </div>
          </div>
          {isZoomed && (
            <Toggle
              checked={visibility.serviceArea}
              onChange={() => onToggleVisibility('serviceArea')}
              label={t.map.opsCard.serviceAreaLabel}
            />
          )}
        </div>
      </div>

      {!isZoomed && (
        <Button variant="secondary" fullWidth className="mt-2.5 h-9 text-[12.5px]" onClick={onZoomToServiceArea}>
          {t.map.opsCard.zoomToServiceArea}
        </Button>
      )}
    </div>
  )
}

function PopupStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10.5px] uppercase tracking-[.4px] text-mist">{label}</div>
      <div className="truncate text-[12.5px] font-semibold text-ink">{value}</div>
    </div>
  )
}

function CloseIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
      <line x1="5" y1="5" x2="19" y2="19" />
      <line x1="19" y1="5" x2="5" y2="19" />
    </svg>
  )
}

/**
 * Renders a Leaflet PathOptions object as a small swatch — border from
 * color/weight/dashArray, fill from fillColor/fillOpacity — so it can never
 * drift from what's actually drawn on the map (no hand-picked hex here).
 * `background`, when given, sits behind the swatch — without it, a white or
 * light-gray outline-only swatch (OSM/Satellite's district/sub-district
 * lines) can disappear against the sidebar/legend's own white background.
 */
function StyleSwatch({ style, background }: { style: PathOptions; background?: string }) {
  const weight = typeof style.weight === 'number' ? style.weight : 1
  const borderWidth = Math.max(1, Math.round(weight))
  const hasFill = style.fill !== false && Boolean(style.fillColor)
  return (
    <span
      className="relative h-3 w-3 flex-none overflow-hidden rounded-[3px]"
      style={{ background, border: `${borderWidth}px ${style.dashArray ? 'dashed' : 'solid'} ${style.color ?? 'transparent'}` }}
    >
      {hasFill && (
        <span className="absolute inset-0" style={{ background: style.fillColor as string, opacity: (style.fillOpacity as number) ?? 1 }} />
      )}
    </span>
  )
}

/** The 4 OPS type colors as a small dot cluster — used wherever "Open Public Space" as a whole needs one swatch. */
function OpsTypeSwatch() {
  return (
    <span className="grid h-3 w-3 flex-none grid-cols-2 grid-rows-2 gap-[1px]">
      {opsTypeValues.map((type) => (
        <span key={type} className="rounded-full" style={{ background: getOpsTypeColor(type) }} />
      ))}
    </span>
  )
}

/** Resolves the right swatch for a sidebar layer id — district/sub-district read mapStyle directly so each basemap's own stroke color/fill always matches what's drawn, on a background chip that matches the current basemap so a white or light-gray line is never invisible. */
function LayerSwatch({ layerId, basemap }: { layerId: string; basemap: BasemapKey }) {
  if (layerId === 'open-spaces') return <OpsTypeSwatch />
  if (layerId === 'service-areas') return <StyleSwatch style={getAllServiceAreasStyle()} />
  const chipBackground = mapStyle.swatchChipBackground[basemap]
  if (layerId === 'street-network') return <StyleSwatch background={chipBackground} style={roadStyleByBasemap[basemap]} />
  if (layerId === 'population') {
    return <StyleSwatch style={{ fill: true, fillColor: populationClasses[3].color, fillOpacity: 0.75, stroke: false }} />
  }
  if (layerId === 'subdistrict-boundaries') return <StyleSwatch background={chipBackground} style={getSubDistrictStyle(basemap)} />
  if (layerId === 'district-boundaries') {
    const style =
      basemap === 'gis'
        ? {
            color: mapStyle.district.color,
            weight: mapStyle.district.weight,
            fill: true,
            fillColor: mapStyle.district.fillColor,
            fillOpacity: mapStyle.district.fillOpacity,
          }
        : getDistrictOutlineStyle(basemap)
    return <StyleSwatch background={chipBackground} style={style} />
  }
  return null
}

function MapLegendCard({
  title,
  rows,
  extra,
}: {
  title: string
  rows: { id: string; label: string; swatch: ReactNode }[]
  extra?: ReactNode
}) {
  return (
    <div className="w-[220px] select-none rounded-xl border border-line bg-card p-[14px_16px] shadow-card">
      <p className="mb-2 text-xs font-bold text-ink">{title}</p>
      <div className="flex flex-col gap-[7px]">
        {rows.map((row) => (
          <div key={row.id} className="flex items-center gap-2 text-[12px] text-slate">
            {row.swatch}
            {row.label}
          </div>
        ))}
      </div>
      {extra}
    </div>
  )
}

// Real reference sizes: a typical 15-minute park / sports ground (~1,000 m²),
// a mid-size park (100,000 m²), and the largest parks (~1 km²).
const OPS_SIZE_LEGEND_SQM = [1_000, 100_000, 1_000_000]
// Fits the largest legend circle (radius ≈ maxRadius) plus its stroke.
const SIZE_LEGEND_BOX = 2 * mapStyle.opsPoint.maxRadius + 4

/** 3 reference bubbles (by real OPS area, in m²) at the same radius the map's own points use, so the legend never drifts out of sync with what's actually drawn. */
function OpsSizeLegend({ label, language }: { label: string; language: Language }) {
  return (
    <div className="mt-2.5 border-t border-line pt-2.5">
      <p className="mb-1.5 text-[11px] font-semibold text-slate">{label}</p>
      <div className="flex items-end gap-3">
        {OPS_SIZE_LEGEND_SQM.map((sqm) => {
          const radius = getOpsPointRadius(sqm)
          return (
            <div key={sqm} className="flex flex-col items-center gap-1">
              <svg width={SIZE_LEGEND_BOX} height={SIZE_LEGEND_BOX} className="flex-none overflow-visible">
                <circle
                  cx={SIZE_LEGEND_BOX / 2}
                  cy={SIZE_LEGEND_BOX - 4 - radius}
                  r={radius}
                  fill="none"
                  stroke="var(--color-slate)"
                  strokeWidth={1.5}
                />
              </svg>
              <span className="text-[10px] text-mist">{formatAreaSqm(sqm, language)}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function GridIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}

function MinusIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}

function FitIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round">
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <line x1="12" y1="1.5" x2="12" y2="4.5" />
      <line x1="12" y1="19.5" x2="12" y2="22.5" />
      <line x1="1.5" y1="12" x2="4.5" y2="12" />
      <line x1="19.5" y1="12" x2="22.5" y2="12" />
    </svg>
  )
}
