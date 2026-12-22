import bearing from '@turf/bearing'
import destination from '@turf/destination'
import distance from '@turf/distance'
import type { GreenPoints, LngLat, Units } from '../domain/types'

export const METERS_PER_YARD = 0.9144

export function metersBetween(a: LngLat, b: LngLat): number {
  return distance(a, b, { units: 'meters' })
}

export function yardsBetween(a: LngLat, b: LngLat): number {
  return metersBetween(a, b) / METERS_PER_YARD
}

/** Distance in the user's units, rounded to a whole number. */
export function displayDistance(a: LngLat, b: LngLat, units: Units): number {
  const m = metersBetween(a, b)
  return Math.round(units === 'yards' ? m / METERS_PER_YARD : m)
}

export function bearingBetween(a: LngLat, b: LngLat): number {
  return bearing(a, b)
}

export function midpoint(a: LngLat, b: LngLat): LngLat {
  const d = metersBetween(a, b)
  return destination(a, d / 2, bearing(a, b), { units: 'meters' }).geometry
    .coordinates as LngLat
}

export function offset(from: LngLat, meters: number, bearingDeg: number): LngLat {
  return destination(from, meters, bearingDeg, { units: 'meters' }).geometry
    .coordinates as LngLat
}

/** The real middle of the green: set explicitly, or halfway between front and back. */
export function trueMiddle(g: GreenPoints): LngLat | undefined {
  return g.middle ?? (g.front && g.back ? midpoint(g.front, g.back) : undefined)
}

/** What `greenMiddle` is measuring to: only one edge may be mapped. */
export function greenSpot(g: GreenPoints): 'middle' | 'front' | 'back' {
  return trueMiddle(g) || (!g.front && !g.back) ? 'middle' : g.front ? 'front' : 'back'
}

/** The spot on the green to play to: the middle, or the one edge that's mapped (see `greenSpot`). */
export function greenMiddle(g: GreenPoints): LngLat | undefined {
  return trueMiddle(g) ?? g.front ?? g.back
}

/**
 * Front and back of a green polygon, as seen from the direction of play.
 * Projects every vertex onto the line of play through the centroid and
 * takes the nearest and farthest.
 */
export function frontBackFromPolygon(
  ring: LngLat[],
  playFrom: LngLat,
): Required<GreenPoints> {
  const centroid = polygonCentroid(ring)
  const dir = bearingBetween(playFrom, centroid)
  let min = 0
  let max = 0
  for (const v of ring) {
    const d = metersBetween(centroid, v)
    if (d === 0) continue
    const angle = ((bearingBetween(centroid, v) - dir) * Math.PI) / 180
    const along = d * Math.cos(angle)
    min = Math.min(min, along)
    max = Math.max(max, along)
  }
  return {
    front: offset(centroid, min, dir),
    middle: centroid,
    back: offset(centroid, max, dir),
  }
}

export function polygonCentroid(ring: LngLat[]): LngLat {
  const pts =
    ring.length > 1 &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1)
      : ring
  const sum = pts.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0])
  return [sum[0] / pts.length, sum[1] / pts.length]
}

export function pointInRing(p: LngLat, ring: LngLat[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}
