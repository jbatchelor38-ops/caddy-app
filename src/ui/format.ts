import type { LngLat, Units } from '../domain/types'
import { metersBetween } from '../geo/geo'
export const unitShort = (u: Units) => (u === 'yards' ? 'yd' : 'm')

/** "3.2 mi away" or "5.1 km away", for when you're far from the hole. */
export function awayText(a: LngLat, b: LngLat, units: Units): string {
  const m = metersBetween(a, b)
  const n = units === 'yards' ? m / 1609.344 : m / 1000
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units === 'yards' ? 'mi' : 'km'} away`
}
