import type { Course, LngLat } from '../domain/types'

/**
 * Saves a course's satellite photos for use with no signal.
 *
 * Uses USGS imagery, which is public domain, so storing it is fine. Esri's
 * sharper photos are only kept as you view them (Esri's terms don't allow
 * bulk downloads). With no signal the map shows Esri where it has it and
 * USGS underneath. The service worker stores each tile as it's fetched.
 */
export const USGS_TILE = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'
const ZOOMS = [13, 14, 15, 16]
/** Margin around the course's mapped spots, in degrees (about 400 m). */
const PAD = 0.004
/** Spots further than this from the clubhouse (about 3 km) are mis-taps, so they're left out. */
const MAX_SPREAD = 0.03
/** A course never needs more than this. More means something is mapped in the wrong place. */
export const MAX_TILES = 1500
/** Must match the service worker's cache for USGS tiles (vite.config.ts). */
export const OFFLINE_CACHE = 'offline-maps'

export function courseBounds(course: Course): [number, number, number, number] {
  const pts: LngLat[] = [course.center]
  for (const n of course.nines) for (const h of n.holes) {
    if (h.tee) pts.push(h.tee)
    for (const p of [h.green.front, h.green.middle, h.green.back]) if (p) pts.push(p)
  }
  const near = (p: LngLat) => Math.abs(p[0] - course.center[0]) < MAX_SPREAD && Math.abs(p[1] - course.center[1]) < MAX_SPREAD
  for (let i = pts.length - 1; i > 0; i--) if (!near(pts[i])) pts.splice(i, 1)
  const lngs = pts.map((p) => p[0])
  const lats = pts.map((p) => p[1])
  // With nothing mapped yet, cover about 1.5 km around the clubhouse.
  const pad = pts.length === 1 ? 0.008 : PAD
  return [Math.min(...lngs) - pad, Math.min(...lats) - pad, Math.max(...lngs) + pad, Math.max(...lats) + pad]
}

const tileX = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z)
const tileY = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z)
}

export function tileUrls(bounds: [number, number, number, number]): string[] {
  const [w, s, e, n] = bounds
  const urls: string[] = []
  for (const z of ZOOMS) {
    for (let x = tileX(w, z); x <= tileX(e, z); x++) {
      for (let y = tileY(n, z); y <= tileY(s, z); y++) {
        urls.push(USGS_TILE.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`))
      }
    }
  }
  return urls
}

export type SaveResult = { saved: number; total: number; tooBig?: boolean; noCache?: boolean }

/**
 * Downloads every tile and writes it into the offline cache itself, so it's
 * kept even before the service worker has taken over the page. Counts only
 * tiles that were actually stored.
 */
export async function saveCourseMaps(course: Course, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<SaveResult> {
  const urls = tileUrls(courseBounds(course))
  if (urls.length > MAX_TILES) return { saved: 0, total: urls.length, tooBig: true }
  if (typeof caches === 'undefined') return { saved: 0, total: urls.length, noCache: true }
  // Ask the phone not to clear saved data when space runs low.
  void navigator.storage?.persist?.().catch(() => false)
  const cache = await caches.open(OFFLINE_CACHE)
  let saved = 0
  let done = 0
  let next = 0
  const worker = async () => {
    while (next < urls.length && !signal?.aborted) {
      const url = urls[next++]
      try {
        if (await cache.match(url, { ignoreVary: true })) saved++
        else {
          const r = await fetch(url, { signal, mode: 'cors', referrerPolicy: 'no-referrer' })
          if (r.ok) {
            await cache.put(url, r)
            saved++
          }
        }
      } catch {
        // One missing tile isn't worth stopping for.
      }
      onProgress?.(++done, urls.length)
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  if (saved > 0 && !signal?.aborted) markSaved(course.id, saved, urls.length)
  return { saved, total: urls.length }
}

/** How many of this course's photos are on the phone right now. */
export async function countSavedTiles(course: Course): Promise<{ saved: number; total: number }> {
  const urls = tileUrls(courseBounds(course))
  if (typeof caches === 'undefined' || urls.length > MAX_TILES) return { saved: 0, total: urls.length }
  const kept = new Set((await (await caches.open(OFFLINE_CACHE)).keys()).map((r) => r.url.split('?')[0]))
  return { saved: urls.filter((u) => kept.has(u)).length, total: urls.length }
}

const SAVED_KEY = 'caddy-offline-saved'
type SavedInfo = { at: number; saved: number; total: number }

function readSaved(): Record<string, SavedInfo> {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '{}') as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, SavedInfo>) : {}
  } catch {
    return {}
  }
}

function markSaved(courseId: string, saved: number, total: number) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ ...readSaved(), [courseId]: { at: Date.now(), saved, total } }))
  } catch {
    // Storage blocked: the tiles are still saved, only the date isn't.
  }
}

/** When this course was last saved for no signal, if ever. */
export function lastSaved(courseId: string): SavedInfo | undefined {
  const s = readSaved()[courseId]
  return s && typeof s.at === 'number' && typeof s.saved === 'number' && typeof s.total === 'number' ? s : undefined
}
