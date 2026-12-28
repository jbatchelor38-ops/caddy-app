import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useRef } from 'react'
import type { GreenPoints, Hazard, LngLat, Settings } from '../domain/types'
import { frameView } from '../geo/frame'
import type { Padding } from '../geo/frame'
import { bearingBetween, greenMiddle, offset, yardsBetween } from '../geo/geo'
import { maxGreenZoom, tournamentOn } from '../domain/tournament'
import { useStore } from '../state/store'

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

const MAX_ZOOM = 20

export type MarkerKind = 'tee' | 'fairway' | 'front' | 'middle' | 'back' | 'player' | 'target' | 'aim' | 'pin'

export interface MapViewProps {
  holeKey: string
  courseCenter: LngLat
  tee?: LngLat
  /** Where you like your tee shot to finish. */
  fairway?: LngLat
  green: GreenPoints
  player?: LngLat
  /** Greys the player dot when the GPS fix is weak or old. */
  playerStale?: boolean
  target?: LngLat
  /** The caddy's suggested aim spot, when you haven't tapped a target. */
  aim?: LngLat
  /** Where the ball will probably finish. `own`: drawn from your shots, not a guess. */
  landing?: { ring: LngLat[]; own: boolean }
  /** Mapped trouble, and a half-placed one while mapping. */
  hazards?: Hazard[]
  draftHazard?: Hazard
  /** Flashes one hazard so you can see which it is. A new `n` flashes it again. */
  flash?: { id: string; n: number }
  imagery: Settings['imagery']
  /** Labels drawn at the middle of each line segment. */
  playerToTargetLabel?: string
  targetToGreenLabel?: string
  playerToGreenLabel?: string
  onTap: (p: LngLat) => void
  /** The pin you placed. It can be dragged while the map is on the green. */
  pin?: LngLat
  onPin?: (p: LngLat) => void
  /** What to frame: the whole hole, what's left of it from you, the shot into the green, or the green itself. */
  focus?: 'hole' | 'ahead' | 'approach' | 'green'
  /** For `ahead`: yards left when it was last framed. A new number frames it again. */
  aheadFrom?: number
  /** A new number frames the hole again after you've moved the map. */
  refit?: number
  /** `split`: the hole is framed in the left half, with its details in cards over the right half. `bare`: only the hole. */
  layout?: 'full' | 'split' | 'bare'
  /** Whether you've moved the map yourself. The framing leaves it alone from then on. */
  onMoved?: (moved: boolean) => void
  /** Round replay: the shots tracked on this hole, drawn in place of the live lines. */
  trail?: { id: string; n: number; from: LngLat; to?: LngLat; on: boolean }[]
  onTrail?: (id: string) => void
}

export function MapView(props: MapViewProps) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const markers = useRef(new Map<string, maplibregl.Marker>())
  const onTap = useRef(props.onTap)
  const loaded = useRef(false)
  const pendingLines = useRef<GeoJSON.FeatureCollection>(emptyLines())
  const pendingLanding = useRef<GeoJSON.FeatureCollection>(emptyLines())
  const pendingHazards = useRef<GeoJSON.FeatureCollection>(emptyLines())
  const onPin = useRef(props.onPin)
  const onMoved = useRef(props.onMoved)
  const onTrail = useRef(props.onTrail)
  const trailMarkers = useRef(new Map<string, maplibregl.Marker>())
  // Kept across small reframes, so moving the map by hand stays moved until you ask for more.
  const moved = useRef<{ key: string; by: boolean }>({ key: '', by: false })
  const spots = useRef({ player: props.player, target: props.target, aim: props.aim, pin: props.pin, trail: props.trail })
  useEffect(() => {
    onTap.current = props.onTap
    onPin.current = props.onPin
    onMoved.current = props.onMoved
    onTrail.current = props.onTrail
    spots.current = { player: props.player, target: props.target, aim: props.aim, pin: props.pin, trail: props.trail }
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
          // Public-domain USGS photos under Esri. Saved by Courses › Save for No Signal, so with a weak
          // or no signal any Esri tile that wasn't kept shows the saved USGS photo instead of black.
          backup: { type: 'raster', tiles: [...IMAGERY.usgs.tiles], tileSize: 256, maxzoom: IMAGERY.usgs.maxzoom, attribution: IMAGERY.usgs.attribution },
          lines: { type: 'geojson', data: emptyLines() },
          hazards: { type: 'geojson', data: emptyLines() },
          landing: { type: 'geojson', data: emptyLines() },
        },
        layers: [
          { id: 'backup', type: 'raster', source: 'backup', layout: { visibility: props.imagery === 'esri' ? 'visible' : 'none' } },
          { id: 'imagery', type: 'raster', source: 'imagery' },
          // Where the ball will probably finish: a solid gold edge from your own shots, dashed for a guess.
          { id: 'landing-fill', type: 'fill', source: 'landing', paint: { 'fill-color': '#ffd60a', 'fill-opacity': 0.14 } },
          { id: 'landing-casing', type: 'line', source: 'landing', paint: { 'line-color': 'rgba(0,0,0,0.45)', 'line-width': 4 } },
          { id: 'landing-own', type: 'line', source: 'landing', filter: ['get', 'own'], paint: { 'line-color': '#ffd60a', 'line-width': 2 } },
          { id: 'landing-guess', type: 'line', source: 'landing', filter: ['!', ['get', 'own']], paint: { 'line-color': '#ffd60a', 'line-width': 2, 'line-dasharray': [2, 2] } },
          // A white glow under one hazard, shown only while it flashes.
          {
            id: 'flash-line',
            type: 'line',
            source: 'hazards',
            filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'id'], '']],
            layout: { 'line-cap': 'round' },
            paint: { 'line-color': '#ffffff', 'line-width': 22, 'line-blur': 3, 'line-opacity': 0, 'line-opacity-transition': { duration: 200 } },
          },
          {
            id: 'flash-point',
            type: 'circle',
            source: 'hazards',
            filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'id'], '']],
            paint: { 'circle-color': '#ffffff', 'circle-radius': 18, 'circle-blur': 0.4, 'circle-opacity': 0, 'circle-opacity-transition': { duration: 200 } },
          },
          // Trouble: a thick coloured band from one end to the other, a dot for a single spot.
          {
            id: 'hazard-casing',
            type: 'line',
            source: 'hazards',
            filter: ['==', ['geometry-type'], 'LineString'],
            layout: { 'line-cap': 'round' },
            paint: { 'line-color': 'rgba(0,0,0,0.75)', 'line-width': 10 },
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
            // A half-placed hazard is a hollow ring, so it can't pass for a saved one.
            paint: {
              'circle-color': HAZARD_COLOR,
              'circle-opacity': ['case', ['get', 'draft'], 0, 1],
              'circle-radius': ['case', ['get', 'draft'], 10, 7],
              'circle-stroke-color': ['case', ['get', 'draft'], HAZARD_COLOR, 'rgba(0,0,0,0.75)'],
              'circle-stroke-width': ['case', ['get', 'draft'], 3.5, 2.5],
            },
          },
          {
            id: 'lines',
            type: 'line',
            source: 'lines',
            paint: {
              // The shot picked in a replay is gold and thicker.
              'line-color': ['case', ['==', ['get', 'on'], true], '#ffd60a', '#ffffff'],
              'line-width': ['case', ['==', ['get', 'on'], true], 4, 2.5],
              'line-dasharray': [2, 1.5],
            },
          },
        ],
      },
      center: props.courseCenter,
      zoom: 15,
      maxZoom: MAX_ZOOM,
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
      ;(m.getSource('landing') as maplibregl.GeoJSONSource | undefined)?.setData(pendingLanding.current)
    })
    map.current = m
    const placed = markers.current
    const trail = trailMarkers.current
    return () => {
      loaded.current = false
      m.remove()
      map.current = null
      placed.clear()
      trail.clear()
    }
    // Recreate only when the imagery source changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.imagery])

  // Show the USGS layer under Esri only (with USGS chosen it's already the main layer).
  useEffect(() => {
    const m = map.current
    if (!m) return
    const apply = () => m.getLayer('backup') && m.setLayoutProperty('backup', 'visibility', props.imagery === 'esri' ? 'visible' : 'none')
    if (loaded.current) apply()
    else m.once('load', apply)
  }, [props.imagery])

  // Tournament Mode keeps every picture of a green small, in a replay too. Set before the framing below, which it limits.
  const { data } = useStore()
  const small = tournamentOn(data)
  const lat = Math.round(props.courseCenter[1] * 100) / 100
  useEffect(() => {
    map.current?.setMaxZoom(small ? Math.min(MAX_ZOOM, maxGreenZoom(lat)) : MAX_ZOOM)
  }, [small, lat, props.imagery])

  // Frame the hole: tee at the bottom, green at the top.
  const middle = greenMiddle(props.green)
  const focus = props.focus ?? 'hole'
  useEffect(() => {
    const m = map.current
    if (!m) return
    const fit = (points: (LngLat | undefined)[], bearing: number, maxZoom: number) => {
      const c = m.getContainer()
      const pad = framePadding(c)
      const view = frameView(points.filter((p) => p !== undefined), bearing, { width: c.clientWidth, height: c.clientHeight }, pad, maxZoom)
      if (view) m.easeTo({ ...view, bearing, offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2], duration: 600 })
    }
    const frame = () => {
      const { player, target, aim, pin, trail } = spots.current
      if (focus === 'ahead' && middle && player) {
        // The spot you're aiming at, or the corner of a dogleg, may be off the straight line.
        fit([player, target ?? aim, props.fairway && yardsBetween(props.fairway, middle) < yardsBetween(player, middle) ? props.fairway : undefined, middle, props.green.front, props.green.back], bearingBetween(player, middle), 18.8)
      } else if (focus !== 'hole' && middle) {
        // Close in: the green with room around it, and you when you're playing to it.
        const from = props.tee ?? player
        const near = focus === 'green' ? [0, 90, 180, 270].map((b) => offset(middle, 20, b)) : [player]
        fit([middle, props.green.front, props.green.back, pin, ...near], from ? bearingBetween(from, middle) : 0, 19.8)
      } else if (props.tee && middle) {
        // The corner of a dogleg, and in a replay every shot, the wild ones too.
        fit([props.tee, props.fairway, middle, props.green.back, ...(trail ?? []).flatMap((s) => [s.from, s.to])], bearingBetween(props.tee, middle), 18.5)
      } else if (trail?.length) {
        fit([middle, ...trail.flatMap((s) => [s.from, s.to])], 0, 18.5)
      } else if (middle) {
        m.easeTo({ center: middle, zoom: 17.5, bearing: 0, duration: 600 })
      } else if (props.tee) {
        m.easeTo({ center: props.tee, zoom: 17, bearing: 0, duration: 600 })
      } else {
        m.easeTo({ center: props.courseCenter, zoom: 15.5, bearing: 0, duration: 600 })
      }
    }
    // Opening or turning the phone, or hiding the cards, starts fresh: where you'd moved the map no longer fits.
    const key = `${props.holeKey}:${props.refit ?? 0}:${focus === 'green'}:${props.layout}`
    if (moved.current.key !== key) {
      moved.current = { key, by: false }
      onMoved.current?.(false)
    }
    // Camera moves work before tiles finish loading, so frame right away.
    if (!moved.current.by) frame()
    // The hole card and the bottom panel can change size after that (the
    // caddy's line arrives, the score opens): frame again, unless you've
    // moved the map yourself since.
    const mine = (e: { originalEvent?: unknown }) => {
      if (!e.originalEvent || moved.current.by) return
      moved.current.by = true
      onMoved.current?.(true)
    }
    // A pinch or a wheel turn says so itself: its zoom can start without naming the finger behind it.
    const pinch = (e: maplibregl.MapTouchEvent) => {
      if (e.originalEvent.touches.length > 1) mine(e)
    }
    m.on('wheel', mine)
    m.on('touchmove', pinch)
    m.on('dragstart', mine)
    m.on('zoomstart', mine)
    m.on('rotatestart', mine)
    let timer: ReturnType<typeof setTimeout> | undefined
    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
      if (moved.current.by) return
      clearTimeout(timer)
      timer = setTimeout(frame, 150)
    })
    for (const sel of ['.hole-bar', '.sheet', '.status']) {
      const el = document.querySelector(sel)
      if (el) ro?.observe(el)
    }
    // Folding, unfolding and turning the phone change the map itself, and the panel beside it.
    ro?.observe(m.getContainer())
    return () => {
      ro?.disconnect()
      clearTimeout(timer)
      m.off('wheel', mine)
      m.off('touchmove', pinch)
      m.off('dragstart', mine)
      m.off('zoomstart', mine)
      m.off('rotatestart', mine)
    }
    // Only reframe when the hole changes, gets its first positions, or the focus does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.holeKey, props.imagery, Boolean(props.tee && middle), focus, props.refit, props.layout, props.aheadFrom, focus === 'ahead' && Boolean(props.aim)])

  // Markers.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const wanted: [MarkerKind, LngLat | undefined][] = [
      ['tee', props.tee],
      ['fairway', props.fairway],
      ['front', props.green.front],
      // The flag stands there instead, or beside it.
      ['middle', focus === 'green' ? undefined : middle],
      ['back', props.green.back],
      ['player', props.player],
      ['target', props.target],
      ['aim', props.target ? undefined : props.aim],
      ['pin', props.pin],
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
        // The pin stands on its foot, and drags on the green.
        const marker = new maplibregl.Marker({ element: div, anchor: kind === 'pin' ? 'bottom' : 'center' }).setLngLat(pos).addTo(m)
        if (kind === 'pin') marker.on('dragend', () => onPin.current?.(marker.getLngLat().toArray() as LngLat))
        markers.current.set(kind, marker)
      }
    }
    markers.current.get('pin')?.setDraggable(focus === 'green')
    markers.current.get('player')?.getElement().classList.toggle('stale', Boolean(props.playerStale))
  })

  // Hazards.
  useEffect(() => {
    const all = [...(props.hazards ?? []), ...(props.draftHazard ? [{ ...props.draftHazard, draft: true }] : [])]
    pendingHazards.current = {
      type: 'FeatureCollection',
      // A band for a hazard with two ends (round caps, no end dots), a dot for one spot.
      features: all.map((h): GeoJSON.Feature => {
        const props = { id: h.id, kind: h.kind, draft: 'draft' in h }
        return h.b
          ? { type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: [h.a, h.b] } }
          : { type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: h.a } }
      }),
    }
    if (loaded.current) (map.current?.getSource('hazards') as maplibregl.GeoJSONSource | undefined)?.setData(pendingHazards.current)
  }, [props.hazards, props.draftHazard])

  // The likely landing area, with a word under it saying what it is.
  const area = props.landing
  const areaKey = area ? `${area.own}:${area.ring[0]}:${area.ring[12]}` : ''
  useEffect(() => {
    const m = map.current
    pendingLanding.current = {
      type: 'FeatureCollection',
      features: area ? [{ type: 'Feature', properties: { own: area.own }, geometry: { type: 'Polygon', coordinates: [area.ring] } }] : [],
    }
    if (loaded.current) (m?.getSource('landing') as maplibregl.GeoJSONSource | undefined)?.setData(pendingLanding.current)
    const existing = markers.current.get('landing')
    if (!m || !area) {
      existing?.remove()
      markers.current.delete('landing')
      return
    }
    const text = area.own ? 'Likely area' : 'Rough guess'
    // Beside it, clear of the line and the aim ring.
    const at = area.ring[Math.floor(area.ring.length / 4)]
    if (existing) {
      existing.setLngLat(at)
      existing.getElement().textContent = text
    } else {
      const div = document.createElement('div')
      div.className = 'landing-label'
      div.textContent = text
      markers.current.set('landing', new maplibregl.Marker({ element: div, anchor: 'left', offset: [6, 0] }).setLngLat(at).addTo(m))
    }
    // areaKey stands for the area, which is a new object every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaKey, props.imagery])

  // Flash one hazard: on and off three times, or held still when motion is reduced.
  const flashId = props.flash?.id
  const flashN = props.flash?.n
  useEffect(() => {
    const m = map.current
    if (!m || !flashId) return
    const timers: ReturnType<typeof setTimeout>[] = []
    const opacity = (o: number) => {
      if (!loaded.current) return
      m.setPaintProperty('flash-line', 'line-opacity', o)
      m.setPaintProperty('flash-point', 'circle-opacity', o)
    }
    const start = () => {
      m.setFilter('flash-line', ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'id'], flashId]])
      m.setFilter('flash-point', ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'id'], flashId]])
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      const steps = still ? [0.9, 0.9, 0.9, 0.9, 0.9, 0] : [0.95, 0.1, 0.95, 0.1, 0.95, 0]
      steps.forEach((o, i) => timers.push(setTimeout(() => opacity(o), i * 300)))
    }
    if (loaded.current) start()
    else m.once('load', start)
    return () => {
      timers.forEach(clearTimeout)
      m.off('load', start)
      opacity(0)
    }
  }, [flashId, flashN])

  // Lines and labels: player -> target -> green, or player -> green.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const from = props.player ?? props.tee
    const segs: { a: LngLat; b: LngLat; label?: string }[] = []
    if (props.trail) {
      // Drawn below, from the shots themselves.
    } else if (from && props.target) {
      segs.push({ a: from, b: props.target, label: props.playerToTargetLabel })
      if (middle) segs.push({ a: props.target, b: middle, label: props.targetToGreenLabel })
    } else if (from && middle) {
      segs.push({ a: from, b: middle, label: props.playerToGreenLabel })
    }
    pendingLines.current = {
      type: 'FeatureCollection',
      features: [
        ...segs.map((s) => ({ a: s.a, b: s.b, on: false })),
        ...(props.trail ?? []).flatMap((s) => (s.to ? [{ a: s.from, b: s.to, on: s.on }] : [])),
      ].map((s) => ({
        type: 'Feature',
        properties: { on: s.on },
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

  // Replay: a numbered button where each shot was hit from, and a dot where the last one stopped.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const wanted = new Map<string, { at: LngLat; n?: number; on: boolean }>()
    const trail = props.trail ?? []
    trail.forEach((s, i) => {
      wanted.set(s.id, { at: s.from, n: s.n, on: s.on })
      if (s.to && i === trail.length - 1) wanted.set(`${s.id}:end`, { at: s.to, on: s.on })
    })
    for (const [id, marker] of trailMarkers.current) {
      if (wanted.has(id)) continue
      marker.remove()
      trailMarkers.current.delete(id)
    }
    for (const [id, w] of wanted) {
      let marker = trailMarkers.current.get(id)
      if (!marker) {
        const div = document.createElement(w.n ? 'button' : 'div')
        div.className = w.n ? 'trail-dot' : 'marker trail-end'
        if (w.n) {
          div.append(Object.assign(document.createElement('span'), { textContent: String(w.n) }))
          div.addEventListener('click', (e) => {
            e.stopPropagation()
            onTrail.current?.(id)
          })
        }
        marker = new maplibregl.Marker({ element: div }).setLngLat(w.at).addTo(m)
        if (w.n) div.setAttribute('aria-label', `Shot ${w.n}`)
        trailMarkers.current.set(id, marker)
      } else marker.setLngLat(w.at)
      const el = marker.getElement()
      el.classList.toggle('on', w.on)
      if (w.n) el.setAttribute('aria-pressed', String(w.on))
    }
  }, [props.trail, props.imagery])

  return <div ref={el} className="map" />
}

/** Water blue, bunker tan, trees green, out of bounds white. The same colours as the .hz dots in index.css. */
const HAZARD_COLOR: maplibregl.ExpressionSpecification = [
  'match',
  ['get', 'kind'],
  'water', '#2f9bff',
  'bunker', '#c9a25e',
  'trees', '#4caf50',
  'ob', '#ffffff',
  '#ffffff',
]

function emptyLines(): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [] }
}

/**
 * Room to leave around the hole so the tee and the green sit in the open
 * map, not under the hole card, the bottom panel, the buttons or the tab
 * rail. Measured from the screen, so it fits folded and unfolded alike.
 */
function framePadding(map: HTMLElement): Padding {
  const c = map.getBoundingClientRect()
  const pad = { top: 40, bottom: 40, left: 40, right: 40 }
  const rect = (sel: string) => {
    const el = document.querySelector(sel)
    const r = el?.getBoundingClientRect()
    return r && r.width > 0 && r.height > 0 ? r : undefined
  }
  const gap = 18
  // Each panel or button group over the map takes room from the side it sits on.
  const room = (r: DOMRect | undefined, extra = gap) => {
    if (!r) return
    const wide = r.width > c.width * 0.3
    if (wide && r.top < c.top + c.height * 0.3) pad.top = Math.max(pad.top, r.bottom - c.top + extra)
    else if (wide && r.bottom > c.bottom - c.height * 0.3) pad.bottom = Math.max(pad.bottom, c.bottom - r.top + extra)
    else if (r.left > c.left + c.width / 2) pad.right = Math.max(pad.right, c.right - r.left + extra)
    else if (r.right < c.left + c.width / 2) pad.left = Math.max(pad.left, r.right - c.left + extra)
  }
  // Hide Info: nothing over the map to make room for.
  if (document.querySelector('.hole.bare')?.contains(map)) return pad
  // The split screen: the cards fill the right half, and the hole gets the full height of the left.
  const split = document.querySelector('.hole.split')?.contains(map) ? rect('.sheet') : undefined
  if (split) return { ...pad, right: c.right - split.left + pad.left }
  room(rect('.hole-bar'))
  room(rect('.sheet'))
  room(rect('.tools'), 8)
  // Pills under the hole card (GPS, the shot being tracked) count only near the top.
  const status = rect('.status')
  if (status && status.top < c.top + c.height / 3) pad.top = Math.max(pad.top, status.bottom - c.top + 10)
  const rail = rect('.tabbar')
  if (rail && rail.height > rail.width) room(rail)
  // Never squeeze the hole into nothing on a small screen.
  const maxV = c.height * 0.7
  const maxH = c.width * 0.7
  if (pad.top + pad.bottom > maxV) {
    const k = maxV / (pad.top + pad.bottom)
    pad.top *= k
    pad.bottom *= k
  }
  if (pad.left + pad.right > maxH) {
    const k = maxH / (pad.left + pad.right)
    pad.left *= k
    pad.right *= k
  }
  return pad
}
