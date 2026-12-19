import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useRef } from 'react'
import type { GreenPoints, Hazard, LngLat, Settings } from '../domain/types'
import { bearingBetween, greenMiddle } from '../geo/geo'

// MapLibre 6 loads its worker from a separate file; point it at the bundled copy.
maplibregl.setWorkerUrl(workerUrl)

const IMAGERY = {
  esri: {
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    maxzoom: 19,
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
  },
  usgs: {
    tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'],
    maxzoom: 16,
    attribution: 'Imagery: USGS The National Map',
  },
} as const

export type MarkerKind = 'tee' | 'front' | 'middle' | 'back' | 'player' | 'target' | 'aim'

export interface MapViewProps {
  holeKey: string
  courseCenter: LngLat
  tee?: LngLat
  green: GreenPoints
  player?: LngLat
  /** Greys the player dot when the GPS fix is weak or old. */
  playerStale?: boolean
  target?: LngLat
  /** The caddy's suggested aim spot, when you haven't tapped a target. */
  aim?: LngLat
  /** Mapped trouble, and a half-placed one while mapping. */
  hazards?: Hazard[]
  draftHazard?: Hazard
  imagery: Settings['imagery']
  /** Labels drawn at the middle of each line segment. */
  playerToTargetLabel?: string
  targetToGreenLabel?: string
  playerToGreenLabel?: string
  onTap: (p: LngLat) => void
}

export function MapView(props: MapViewProps) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const markers = useRef(new Map<string, maplibregl.Marker>())
  const onTap = useRef(props.onTap)
  const loaded = useRef(false)
  const pendingLines = useRef<GeoJSON.FeatureCollection>(emptyLines())
  const pendingHazards = useRef<GeoJSON.FeatureCollection>(emptyLines())
  useEffect(() => {
    onTap.current = props.onTap
  })

  useEffect(() => {
    if (!el.current) return
    const src = IMAGERY[props.imagery]
    const m = new maplibregl.Map({
      container: el.current,
      style: {
        version: 8,
        sources: {
          imagery: { type: 'raster', tiles: [...src.tiles], tileSize: 256, maxzoom: src.maxzoom, attribution: src.attribution },
          lines: { type: 'geojson', data: emptyLines() },
          hazards: { type: 'geojson', data: emptyLines() },
        },
        layers: [
          { id: 'imagery', type: 'raster', source: 'imagery' },
          // Trouble: a thick coloured band from one end to the other, a dot for a single spot.
          {
            id: 'hazard-casing',
            type: 'line',
            source: 'hazards',
            filter: ['==', ['geometry-type'], 'LineString'],
            layout: { 'line-cap': 'round' },
            paint: { 'line-color': 'rgba(0,0,0,0.45)', 'line-width': 9 },
          },
          {
            id: 'hazard-lines',
            type: 'line',
            source: 'hazards',
            filter: ['==', ['geometry-type'], 'LineString'],
            layout: { 'line-cap': 'round' },
            paint: { 'line-color': HAZARD_COLOR, 'line-width': 6 },
          },
          {
            id: 'hazard-points',
            type: 'circle',
            source: 'hazards',
            filter: ['==', ['geometry-type'], 'Point'],
            paint: { 'circle-color': HAZARD_COLOR, 'circle-radius': 6, 'circle-stroke-color': 'rgba(0,0,0,0.55)', 'circle-stroke-width': 2 },
          },
          {
            id: 'lines',
            type: 'line',
            source: 'lines',
            paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
          },
        ],
      },
      center: props.courseCenter,
      zoom: 15,
      maxZoom: 20,
      attributionControl: { compact: true },
      pitchWithRotate: false,
    })
    m.touchZoomRotate.disableRotation()
    m.on('click', (e) => onTap.current([e.lngLat.lng, e.lngLat.lat]))
    // 'load' fires once. After it, sources can be updated at any time.
    m.on('load', () => {
      loaded.current = true
      ;(m.getSource('lines') as maplibregl.GeoJSONSource | undefined)?.setData(pendingLines.current)
      ;(m.getSource('hazards') as maplibregl.GeoJSONSource | undefined)?.setData(pendingHazards.current)
    })
    map.current = m
    const placed = markers.current
    return () => {
      loaded.current = false
      m.remove()
      map.current = null
      placed.clear()
    }
    // Recreate only when the imagery source changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.imagery])

  // Frame the hole: tee at the bottom, green at the top.
  const middle = greenMiddle(props.green)
  useEffect(() => {
    const m = map.current
    if (!m) return
    const frame = () => {
      if (props.tee && middle) {
        const bounds = new maplibregl.LngLatBounds(props.tee, props.tee).extend(middle)
        if (props.green.back) bounds.extend(props.green.back)
        m.fitBounds(bounds, {
          bearing: bearingBetween(props.tee, middle),
          padding: { top: 90, bottom: 60, left: 50, right: 110 },
          maxZoom: 18.5,
          duration: 600,
        })
      } else if (middle) {
        m.easeTo({ center: middle, zoom: 17.5, bearing: 0, duration: 600 })
      } else if (props.tee) {
        m.easeTo({ center: props.tee, zoom: 17, bearing: 0, duration: 600 })
      } else {
        m.easeTo({ center: props.courseCenter, zoom: 15.5, bearing: 0, duration: 600 })
      }
    }
    // Camera moves work before tiles finish loading, so frame right away.
    frame()
    // Only reframe when the hole changes or gets its first positions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.holeKey, props.imagery, Boolean(props.tee && middle)])

  // Markers.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const wanted: [MarkerKind, LngLat | undefined][] = [
      ['tee', props.tee],
      ['front', props.green.front],
      ['middle', middle],
      ['back', props.green.back],
      ['player', props.player],
      ['target', props.target],
      ['aim', props.target ? undefined : props.aim],
    ]
    for (const [kind, pos] of wanted) {
      const existing = markers.current.get(kind)
      if (!pos) {
        existing?.remove()
        markers.current.delete(kind)
        continue
      }
      if (existing) existing.setLngLat(pos)
      else {
        const div = document.createElement('div')
        div.className = `marker marker-${kind}`
        markers.current.set(kind, new maplibregl.Marker({ element: div }).setLngLat(pos).addTo(m))
      }
    }
    markers.current.get('player')?.getElement().classList.toggle('stale', Boolean(props.playerStale))
  })

  // Hazards.
  useEffect(() => {
    const all = [...(props.hazards ?? []), ...(props.draftHazard ? [props.draftHazard] : [])]
    pendingHazards.current = {
      type: 'FeatureCollection',
      features: all.flatMap((h): GeoJSON.Feature[] => {
        const props = { kind: h.kind }
        if (!h.b) return [{ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: h.a } }]
        return [
          { type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: [h.a, h.b] } },
          { type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: h.a } },
          { type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: h.b } },
        ]
      }),
    }
    if (loaded.current) (map.current?.getSource('hazards') as maplibregl.GeoJSONSource | undefined)?.setData(pendingHazards.current)
  }, [props.hazards, props.draftHazard])

  // Lines and labels: player -> target -> green, or player -> green.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const from = props.player ?? props.tee
    const segs: { a: LngLat; b: LngLat; label?: string }[] = []
    if (from && props.target) {
      segs.push({ a: from, b: props.target, label: props.playerToTargetLabel })
      if (middle) segs.push({ a: props.target, b: middle, label: props.targetToGreenLabel })
    } else if (from && middle) {
      segs.push({ a: from, b: middle, label: props.playerToGreenLabel })
    }
    pendingLines.current = {
      type: 'FeatureCollection',
      features: segs.map((s) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: [s.a, s.b] },
      })),
    }
    if (loaded.current) {
      ;(m.getSource('lines') as maplibregl.GeoJSONSource | undefined)?.setData(pendingLines.current)
    }

    for (let i = 0; i < 2; i++) {
      const key = `label-${i}`
      const seg = segs[i]
      const existing = markers.current.get(key)
      if (!seg?.label) {
        existing?.remove()
        markers.current.delete(key)
        continue
      }
      const at: LngLat = [(seg.a[0] + seg.b[0]) / 2, (seg.a[1] + seg.b[1]) / 2]
      if (existing) {
        existing.setLngLat(at)
        existing.getElement().textContent = seg.label
      } else {
        const div = document.createElement('div')
        div.className = 'line-label'
        div.textContent = seg.label
        markers.current.set(key, new maplibregl.Marker({ element: div }).setLngLat(at).addTo(m))
      }
    }
  })

  return <div ref={el} className="map" />
}

/** Water blue, bunker sand, trees green, out of bounds white. */
const HAZARD_COLOR: maplibregl.ExpressionSpecification = [
  'match',
  ['get', 'kind'],
  'water', '#2f9bff',
  'bunker', '#f3d99b',
  'trees', '#7fd856',
  'ob', '#ffffff',
  '#ffffff',
]

function emptyLines(): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [] }
}
