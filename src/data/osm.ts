import { frontBackFromPolygon, metersBetween, pointInRing, polygonCentroid } from '../geo/geo'
import type { Course, GreenPoints, LngLat } from '../domain/types'

// Public Overpass servers. They are busy at times, so try each in turn.
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]

export interface OsmElement {
  type: 'node' | 'way' | 'relation'
  id: number
  tags?: Record<string, string>
  geometry?: { lat: number; lon: number }[]
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
}

export interface OsmHole {
  ref: number
  par?: number
  tee: LngLat
  green: GreenPoints
}

/** Long enough for a busy server, short enough not to leave you waiting on a weak signal. */
const TIMEOUT_MS = 30_000

/**
 * OpenStreetMap's servers can turn away a web page that doesn't say which
 * site is asking. The app otherwise hides that, so these requests name the
 * app's address (never the page or anything about you).
 */
export const ASK: RequestInit = { referrerPolicy: 'origin' }

/** Why a lookup failed, in words that say what to do. */
export function osmTrouble(e: unknown): Error {
  // fetch throws a TypeError when it never reached the server.
  return new Error(
    e instanceof TypeError ? "Couldn't reach OpenStreetMap. Check your signal and try again." : "OpenStreetMap's servers are busy right now. Try again in a minute.",
    { cause: e },
  )
}

/** Asks OpenStreetMap's Overpass servers, trying each in turn. */
export async function overpass(query: string, signal?: AbortSignal, timeout = TIMEOUT_MS): Promise<OsmElement[]> {
  let lastError: unknown
  for (const url of ENDPOINTS) {
    const ctl = new AbortController()
    const stop = () => ctl.abort()
    signal?.addEventListener('abort', stop)
    const timer = setTimeout(stop, timeout)
    try {
      const res = await fetch(url, { ...ASK, method: 'POST', body: new URLSearchParams({ data: query }), signal: ctl.signal })
      if (!res.ok) throw new Error(`${res.status}`)
      // A busy server can answer "OK" with a web page, or with a note that it gave up.
      const json = (await res.json()) as { elements?: OsmElement[]; remark?: string }
      if (!Array.isArray(json.elements) || (!json.elements.length && json.remark)) throw new Error('gave up')
      return json.elements
    } catch (e) {
      if (signal?.aborted) throw e
      lastError = e
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
  }
  throw osmTrouble(lastError)
}

/** Fetches golf holes and greens within ~1 km of the course centre. */
export async function fetchOsmHoles(course: Course, signal?: AbortSignal): Promise<OsmHole[]> {
  const [lon, lat] = course.center
  // ~1 km around the centre, to avoid picking up a neighbouring course.
  const d = 0.009
  const bbox = `${lat - d},${lon - d},${lat + d},${lon + d}`
  const query = `[out:json][timeout:25];(way["golf"="hole"](${bbox});way["golf"="green"](${bbox}););out geom;`
  return parseOsm(await overpass(query, signal))
}

export function parseOsm(elements: OsmElement[]): OsmHole[] {
  const line = (e: OsmElement): LngLat[] => (e.geometry ?? []).map((g) => [g.lon, g.lat])
  const greens = elements.filter((e) => e.tags?.golf === 'green').map(line)
  const holes: OsmHole[] = []
  for (const e of elements) {
    if (e.tags?.golf !== 'hole') continue
    const ref = parseInt(e.tags.ref ?? '', 10)
    const pts = line(e)
    if (!ref || pts.length < 2) continue
    const end = pts[pts.length - 1]
    const approachFrom = pts[pts.length - 2]
    const ring =
      greens.find((g) => pointInRing(end, g)) ??
      greens
        .map((g) => ({ g, d: metersBetween(end, polygonCentroid(g)) }))
        .filter((x) => x.d < 60)
        .sort((a, b) => a.d - b.d)[0]?.g
    holes.push({
      ref,
      par: e.tags.par ? parseInt(e.tags.par, 10) : undefined,
      tee: pts[0],
      green: ring ? frontBackFromPolygon(ring, approachFrom) : { middle: end },
    })
  }
  return holes.sort((a, b) => a.ref - b.ref)
}

/**
 * Copies OSM positions onto holes that have not been mapped by hand.
 * Hole refs 1-9 go to the first nine, 10-18 to the second. A number that
 * shows up at two different tees (two courses side by side) could be either
 * one, so it's left for you to map.
 */
export function applyOsmHoles(course: Course, osm: OsmHole[]): { course: Course; filled: number; pars: number; unsure: number } {
  const twice = new Set(osm.filter((o) => osm.some((x) => x !== o && x.ref === o.ref && metersBetween(x.tee, o.tee) > 40)).map((o) => o.ref))
  osm = osm.filter((o) => !twice.has(o.ref))
  let filled = 0
  let pars = 0
  const holeCount = course.nines.reduce((n, x) => n + x.holes.length, 0)
  const nines = course.nines.map((nine, n) => ({
    ...nine,
    holes: nine.holes.map((h) => {
      const match = osm.find((o) => o.ref === n * 9 + h.number) ??
        (course.nines.length === 1 ? osm.find((o) => o.ref === h.number) : undefined)
      if (!match) return h
      let out = h
      // Stand-in pars (a course from your 18Birdies rounds) take OpenStreetMap's.
      if (course.parsUnchecked && match.par && match.par >= 3 && match.par <= 6) {
        pars++
        out = { ...out, par: match.par }
      }
      if (h.tee || h.green.front || h.green.middle || h.green.back) return out
      filled++
      return { ...out, tee: match.tee, green: match.green, fromOsm: true }
    }),
  }))
  const next: Course = { ...course, nines, updatedAt: Date.now() }
  // Every par filled in: they're real now.
  if (course.parsUnchecked && pars === holeCount) delete next.parsUnchecked
  return { course: next, filled, pars, unsure: twice.size }
}
