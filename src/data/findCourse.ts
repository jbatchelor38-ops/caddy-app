import type { LngLat } from '../domain/types'
import { metersBetween } from '../geo/geo'
import { ASK, osmTrouble, overpass } from './osm'
import type { OsmElement } from './osm'

/**
 * Looks courses up by name or town in OpenStreetMap's place search
 * (Nominatim). What you type is sent, with the part of the country you're in
 * (or your home course is, when location is off), so nearer places come
 * first. It runs only when you tap Search, and never asks more than once a
 * second, as Nominatim's usage policy wants.
 */
const SEARCH_URL = 'https://nominatim.openstreetmap.org/search'
const MAX_RESULTS = 6
/** The most Nominatim gives. A common name has courses all over the world. */
const ASK_FOR = 40
/** Close enough to be the course you mean. */
const CLOSE_METERS = 160_000

export interface PlaceMatch {
  /** The place's own name, e.g. "Star Hill Golf Club". */
  name: string
  /** Where it is, e.g. "Cape Carteret, Carteret County, North Carolina". */
  where: string
  center: LngLat
  /** OpenStreetMap calls it a golf course. */
  golf: boolean
  /** How many holes, when OpenStreetMap says. */
  holes?: number
  /** A town, county or the like: somewhere to look for courses around. */
  town?: boolean
}

interface NominatimPlace {
  lat?: string
  lon?: string
  name?: string
  display_name?: string
  category?: string
  class?: string
  type?: string
}

/** Turns Nominatim's answer into places, golf courses first. */
export function parsePlaces(json: unknown, max = MAX_RESULTS): PlaceMatch[] {
  if (!Array.isArray(json)) return []
  const out: PlaceMatch[] = []
  const seen = new Set<string>()
  for (const p of json as NominatimPlace[]) {
    if (typeof p !== 'object' || p === null) continue
    const lat = Number(p.lat)
    const lon = Number(p.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue
    const display = typeof p.display_name === 'string' ? p.display_name : ''
    const parts = display.split(',').map((s) => s.trim()).filter(Boolean)
    const name = (typeof p.name === 'string' && p.name.trim()) || parts[0] || 'Unnamed place'
    // Drop the name, the postcode and the country, which say little here.
    const where = parts
      .filter((s, i) => !(i === 0 && s === name) && !/^\d[\d -]*$/.test(s) && s !== 'United States')
      .slice(-4)
      .join(', ')
    const key = `${lat.toFixed(3)},${lon.toFixed(3)}`
    if (seen.has(key)) continue
    seen.add(key)
    const kind = p.category ?? p.class
    out.push({
      name: name.slice(0, 80),
      where: where.slice(0, 120),
      center: [lon, lat],
      golf: kind === 'leisure' && p.type === 'golf_course',
      ...(kind === 'place' || (kind === 'boundary' && (p.type === 'administrative' || p.type === 'postal_code')) ? { town: true } : {}),
    })
  }
  return out.sort((a, b) => Number(b.golf) - Number(a.golf)).slice(0, max)
}

/** Both lists, golf courses first, without the same place twice. */
export function mergePlaces(a: PlaceMatch[], b: PlaceMatch[], max = MAX_RESULTS): PlaceMatch[] {
  const seen = new Set<string>()
  return [...a, ...b]
    .filter((p) => {
      const key = `${p.center[1].toFixed(3)},${p.center[0].toFixed(3)}`
      return !seen.has(key) && Boolean(seen.add(key))
    })
    // The two services can put the middle of one course in slightly different spots.
    .filter((p, i, all) => !all.slice(0, i).some((x) => x.golf && p.golf && x.name === p.name && metersBetween(x.center, p.center) < 2000))
    .sort((x, y) => Number(y.golf) - Number(x.golf))
    .slice(0, max)
}

/** Shorter names to try when the full one finds nothing: "Ayden Golf & Country Club" → "Ayden golf". */
export function fallbackQuery(name: string): string | undefined {
  const core = name
    .replace(/&/g, ' ')
    .replace(/\b(golf|country|club|course|and|the|cc|gc|center|centre|lodge|tennis|swim|resort)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const q = core ? `${core} golf` : ''
  return q && q.toLowerCase() !== name.toLowerCase() ? q : undefined
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })

const PLACE_TIMEOUT_MS = 15_000
/** Nominatim asks for no more than one search a second. */
const GAP_MS = 1100
let nextSearch = 0

async function nominatim(params: Record<string, string>, signal?: AbortSignal): Promise<PlaceMatch[]> {
  const now = Date.now()
  // Capped, in case the clock was set back.
  const at = Math.max(now, Math.min(nextSearch, now + 5000))
  nextSearch = at + GAP_MS
  if (at > now) await wait(at - now, signal)
  const ctl = new AbortController()
  const stop = () => ctl.abort()
  signal?.addEventListener('abort', stop)
  const timer = setTimeout(stop, PLACE_TIMEOUT_MS)
  try {
    const url = `${SEARCH_URL}?${new URLSearchParams({ ...params, format: 'jsonv2', limit: String(ASK_FOR) })}`
    const res = await fetch(url, { ...ASK, signal: ctl.signal, headers: { Accept: 'application/json' } })
    if (!res.ok) throw new Error(`${res.status}`)
    return parsePlaces(await res.json(), ASK_FOR)
  } catch (e) {
    throw signal?.aborted ? e : osmTrouble(e)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

/** A part of the country, in whole degrees: about as wide as a large state. */
export function regionBox([lon, lat]: LngLat): string {
  const [x, y] = [Math.round(lon), Math.round(lat)]
  return `${Math.max(-180, x - 4)},${Math.min(90, y + 4)},${Math.min(180, x + 4)},${Math.max(-90, y - 4)}`
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Nearest to `from` first, when that's known. */
const byDistance = (places: PlaceMatch[], from: LngLat | undefined) =>
  from ? places.slice().sort((a, b) => metersBetween(from, a.center) - metersBetween(from, b.center)) : places

/** The town the words name, if they do: the one nearest `near` when there are several. */
export function townNamed(places: PlaceMatch[], q: string, near?: LngLat): PlaceMatch | undefined {
  const [first, ...more] = q.split(',').map(plain).filter(Boolean)
  const towns = places.filter((p) => p.town && plain(p.name) === first)
  // "Millport, SC" already says which one: keep the search's own order.
  return (more.length ? towns : byDistance(towns, near))[0]
}

export interface Found {
  places: PlaceMatch[]
  /** The town the courses are around, when that's what the search was for. */
  town?: PlaceMatch
}

/**
 * Finds golf courses by name or by town. A town gives the courses around it,
 * nearest first. By name, the ones nearest `near` come first, but any distance
 * can be found. Other places are only listed when no golf course came up.
 */
export async function findCourse(name: string, near?: LngLat, signal?: AbortSignal): Promise<Found> {
  const q = name.trim().slice(0, 120)
  if (!q) return { places: [] }
  const search = (words: string) => nominatim({ q: words, ...(near ? { viewbox: regionBox(near) } : {}) }, signal)
  const isClose = (p: PlaceMatch) => near !== undefined && metersBetween(near, p.center) <= CLOSE_METERS
  const found = await search(q)
  let golf = byDistance(found.filter((p) => p.golf), near)
  let town = townNamed(found, q, near)
  const shorter = fallbackQuery(q)
  const core = shorter?.replace(/ golf$/, '')
  if (!town && near && core && plain(core) !== plain(q) && !golf.some(isClose)) {
    // "Millport Club" with nothing by that name close by: maybe the course goes by another name in that town.
    try {
      const t = townNamed(await search(core), core, near)
      if (t && isClose(t)) town = t
    } catch (e) {
      if (signal?.aborted) throw e
    }
  }
  if (town) {
    try {
      const around = await nearbyCourses(town.center, signal)
      if (around.length) return { places: mergePlaces(around, golf, MAX_NEARBY), town }
      if (!golf.length) return { places: [], town }
    } catch (e) {
      if (signal?.aborted || !golf.length) throw e
    }
  }
  if (!golf.length && shorter) {
    try {
      golf = byDistance((await search(shorter)).filter((p) => p.golf), near)
    } catch (e) {
      if (signal?.aborted) throw e
    }
  }
  return { places: golf.length ? golf.slice(0, MAX_NAMED) : found.slice(0, MAX_RESULTS) }
}

const NEARBY_METERS = 40_000
const MAX_NEARBY = 25
const MAX_NAMED = 12
/** How long the course list gets before the place search is asked as well. */
const SECOND_ASK_MS = 6000

/** Golf courses in Overpass's answer, nearest first. One with no name on the map is left out. */
export function parseNearby(elements: OsmElement[], from: LngLat): PlaceMatch[] {
  const out: PlaceMatch[] = []
  for (const e of elements) {
    const name = e.tags?.name?.trim()
    const at = e.center ?? (e.lat !== undefined && e.lon !== undefined ? { lat: e.lat, lon: e.lon } : undefined)
    if (!name || !at || !Number.isFinite(at.lat) || !Number.isFinite(at.lon)) continue
    const center: LngLat = [at.lon, at.lat]
    // A course can be on the map as both an outline and a point.
    if (out.some((p) => p.name === name && metersBetween(p.center, center) < 2000)) continue
    const holes = Number(e.tags?.holes ?? e.tags?.['golf:holes'])
    const where = [e.tags?.['addr:city'], e.tags?.['addr:state']].filter(Boolean).join(', ')
    out.push({ name: name.slice(0, 80), where: where.slice(0, 120), center, golf: true, ...(Number.isInteger(holes) && holes > 0 ? { holes } : {}) })
  }
  return out.sort((a, b) => metersBetween(from, a.center) - metersBetween(from, b.center)).slice(0, MAX_NEARBY)
}

/** The query for courses near a spot. Where you are is rounded to about a kilometer before it's sent. */
export function nearbyQuery([lon, lat]: LngLat): string {
  return `[out:json][timeout:25];nwr["leisure"="golf_course"](around:${NEARBY_METERS},${lat.toFixed(2)},${lon.toFixed(2)});out tags center;`
}

/** The square around a spot, from the same rounded middle. */
export function nearbyBox([lon, lat]: LngLat): string {
  const y = Number(lat.toFixed(2))
  const x = Number(lon.toFixed(2))
  const dy = NEARBY_METERS / 111_000
  const dx = dy / Math.max(0.2, Math.cos((y * Math.PI) / 180))
  return [x - dx, y + dy, x + dx, y - dy].map((n) => n.toFixed(2)).join(',')
}

/**
 * Golf courses within about 25 miles, from OpenStreetMap. The full list comes
 * from its Overpass servers, which are often overloaded. When they refuse or
 * are slow, the place search is asked for the golf courses in the same area.
 */
export async function nearbyCourses(from: LngLat, signal?: AbortSignal): Promise<PlaceMatch[]> {
  const ctl = new AbortController()
  const stop = () => ctl.abort()
  signal?.addEventListener('abort', stop)
  if (signal?.aborted) stop()
  const full = overpass(nearbyQuery(from), ctl.signal).then((e) => parseNearby(e, from))
  const backup = async () => {
    await Promise.race([wait(SECOND_ASK_MS, ctl.signal), full.then(() => new Promise<never>(() => {}), () => undefined)])
    const got = await nominatim({ q: '[leisure=golf_course]', viewbox: nearbyBox(from), bounded: '1' }, ctl.signal)
    const near = byDistance(got.filter((p) => p.golf && p.name !== 'Unnamed place' && metersBetween(from, p.center) <= NEARBY_METERS), from).slice(0, MAX_NEARBY)
    // Nothing isn't proof there's nothing: let the full list have its say.
    return near.length ? near : full
  }
  try {
    return await Promise.any([full, backup()])
  } catch (e) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    throw e instanceof AggregateError ? e.errors[0] : e
  } finally {
    ctl.abort()
    signal?.removeEventListener('abort', stop)
  }
}
