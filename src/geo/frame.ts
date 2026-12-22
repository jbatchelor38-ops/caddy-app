import type { LngLat } from '../domain/types'

/** The map draws the world 512 pixels wide at zoom 0. */
const WORLD = 512
const rad = Math.PI / 180

export interface Padding { top: number; bottom: number; left: number; right: number }

/**
 * The closest view that still holds every point once the map is turned.
 * The map's own fitBounds first boxes the points north-up and then fits that
 * whole box, so a hole running diagonally ended up small in the middle.
 */
export function frameView(points: LngLat[], bearing: number, size: { width: number; height: number }, pad: Padding, maxZoom: number): { center: LngLat; zoom: number } | undefined {
  const w = size.width - pad.left - pad.right
  const h = size.height - pad.top - pad.bottom
  if (!points.length || w <= 0 || h <= 0) return undefined
  const cos = Math.cos(bearing * rad)
  const sin = Math.sin(bearing * rad)
  // Web Mercator, y down, then turned so `bearing` points up the screen.
  const on = points.map(([lng, lat]) => {
    const x = (lng + 180) / 360
    const y = 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * rad) / 2)) / (2 * Math.PI)
    return [x * cos + y * sin, y * cos - x * sin]
  })
  const xs = on.map((p) => p[0])
  const ys = on.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const zoom = Math.min(maxZoom, Math.log2(Math.min(w / (x1 - x0), h / (y1 - y0)) / WORLD))
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const x = cx * cos - cy * sin
  const y = cx * sin + cy * cos
  return { center: [x * 360 - 180, (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2) / rad], zoom }
}
