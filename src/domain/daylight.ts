import type { LngLat } from './types'

/** A round takes about this long a hole until your own pace is known. */
const HOLE_MS = 15 * 60_000
/** Paces outside this are the clock running at lunch, or a tap through the holes. */
const FASTEST_MS = 6 * 60_000
const SLOWEST_MS = 30 * 60_000
/** This many holes in, your own pace says more than the usual one. */
const PACE_HOLES = 3

const rad = Math.PI / 180

/**
 * Sunset (ms) for the day at a place, worked out on the phone with no
 * signal: the standard sunrise equation, good to a couple of minutes away
 * from the poles. Undefined where the sun doesn't set that day.
 */
export function sunsetAt([lng, lat]: LngLat, when: number): number | undefined {
  const DAY = 86_400_000
  const J2000 = Date.UTC(2000, 0, 1, 12)
  // The solar noon nearest to `when` at this longitude, so the day is the golfer's and not UTC's.
  const n = Math.round((when - J2000) / DAY + lng / 360)
  const noon = n - lng / 360
  const m = (357.5291 + 0.98560028 * noon) % 360
  const c = 1.9148 * Math.sin(m * rad) + 0.02 * Math.sin(2 * m * rad) + 0.0003 * Math.sin(3 * m * rad)
  const l = (m + c + 180 + 102.9372) % 360
  const transit = noon + 0.0053 * Math.sin(m * rad) - 0.0069 * Math.sin(2 * l * rad)
  const sinDec = Math.sin(l * rad) * Math.sin(23.4397 * rad)
  const cosDec = Math.cos(Math.asin(sinDec))
  const cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * sinDec) / (Math.cos(lat * rad) * cosDec)
  if (!(Math.abs(cosH) <= 1)) return undefined
  return J2000 + (transit + Math.acos(cosH) / rad / 360) * DAY
}

/** Before a round: about how many of these holes fit before sunset. Undefined when they all do, or the sun is already down. */
export function holesBeforeSunset(sunset: number, now: number, holes: number): number | undefined {
  const fit = Math.floor((sunset - now) / HOLE_MS)
  return fit >= 1 && fit < holes ? fit : undefined
}

/**
 * During a round, standing on hole `idx` (from 0): the hole you'd be on at
 * sunset at the pace you've kept, or undefined when you'd be done by then.
 */
export function holeAtSunset(p: { startedAt: number; now: number; sunset: number; idx: number; holes: number }): number | undefined {
  if (p.idx < PACE_HOLES || p.now >= p.sunset) return undefined
  const pace = (p.now - p.startedAt) / p.idx
  if (pace < FASTEST_MS || pace > SLOWEST_MS) return undefined
  const at = p.idx + Math.floor((p.sunset - p.now) / pace)
  return at < p.holes ? at + 1 : undefined
}
