import type { LngLat } from '../domain/types'
import { metersBetween } from '../geo/geo'
import { overpass } from './osm'
import type { OsmElement } from './osm'

/**
 * Looks a course up by name in OpenStreetMap's place search (Nominatim), to
 * find where a course from your 18Birdies rounds is. Only the name you
 * search for is sent. It runs only when you tap Find, once per tap, which
 * keeps well inside Nominatim's usage policy (at most one search a second).
 */
const SEARCH_URL = 'https://nominatim.openstreetmap.org/search'
const MAX_RESULTS = 6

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
export function parsePlaces(json: unknown): PlaceMatch[] {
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
    out.push({
      name: name.slice(0, 80),
      where: where.slice(0, 120),
      center: [lon, lat],
      golf: (p.category ?? p.class) === 'leisure' && p.type === 'golf_course',
    })
  }
  return out.sort((a, b) => Number(b.golf) - Number(a.golf)).slice(0, MAX_RESULTS)
}

/** Both lists, golf courses first, without the same place twice. */
export function mergePlaces(a: PlaceMatch[], b: PlaceMatch[]): PlaceMatch[] {
  const seen = new Set<string>()
  return [...a, ...b]
    .filter((p) => {
      const key = `${p.center[1].toFixed(3)},${p.center[0].toFixed(3)}`
      return !seen.has(key) && Boolean(seen.add(key))
    })
    .sort((x, y) => Number(y.golf) - Number(x.golf))
    .slice(0, MAX_RESULTS)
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

async function search(q: string, signal?: AbortSignal): Promise<PlaceMatch[]> {
  const url = `${SEARCH_URL}?${new URLSearchParams({ q, format: 'jsonv2', limit: '10' })}`
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`The map search answered ${res.status}. Try again in a minute.`)
  return parsePlaces(await res.json())
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })

/** Searches for a course by name, then by a shorter name if that finds no golf course. */
export async function findCourse(name: string, signal?: AbortSignal): Promise<PlaceMatch[]> {
  const q = name.trim().slice(0, 120)
  if (!q) return []
  let found: PlaceMatch[]
  try {
    found = await search(q, signal)
  } catch (e) {
    if (signal?.aborted) throw e
    throw new Error("Couldn't reach the map search. Check your signal and try again.")
  }
  if (found.some((p) => p.golf)) return found
  const shorter = fallbackQuery(q)
  if (!shorter) return found
  // Nominatim asks for no more than one search a second.
  await wait(1100, signal)
  try {
    const more = await search(shorter, signal)
    return mergePlaces(more, found)
  } catch (e) {
    if (signal?.aborted) throw e
    return found
  }
}

const NEARBY_METERS = 40_000
const MAX_NEARBY = 25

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

/** Golf courses within about 25 miles, from OpenStreetMap. */
export async function nearbyCourses(from: LngLat, signal?: AbortSignal): Promise<PlaceMatch[]> {
  return parseNearby(await overpass(nearbyQuery(from), signal), from)
}
