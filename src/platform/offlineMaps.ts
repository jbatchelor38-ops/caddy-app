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

export function courseBounds(course: Course): [number, number, number, number] {
  const pts: LngLat[] = [course.center]
  for (const n of course.nines) for (const h of n.holes) {
    if (h.tee) pts.push(h.tee)
    for (const p of [h.green.front, h.green.middle, h.green.back]) if (p) pts.push(p)
  }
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

/** Fetches every tile, a few at a time. Returns how many were saved. */
export async function saveCourseMaps(course: Course, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<{ saved: number; total: number }> {
  const urls = tileUrls(courseBounds(course))
  let saved = 0
  let done = 0
  let next = 0
  const worker = async () => {
    while (next < urls.length && !signal?.aborted) {
      const url = urls[next++]
      try {
        const r = await fetch(url, { signal, mode: 'cors', referrerPolicy: 'no-referrer' })
        if (r.ok) saved++
      } catch {
        // One missing tile isn't worth stopping for.
      }
      onProgress?.(++done, urls.length)
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return { saved, total: urls.length }
}
