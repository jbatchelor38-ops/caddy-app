import type { LngLat, Units } from '../domain/types'
import { metersBetween } from '../geo/geo'
export const unitShort = (u: Units) => (u === 'yards' ? 'yd' : 'm')
export const displayYards = (y: number, u: Units) => `${Math.round(u === 'yards' ? y : y * 0.9144)} ${unitShort(u)}`

/** "3.2 mi from you" or "5.1 km from Millport": always says where it's measured from. */
export function distanceFrom(a: LngLat, b: LngLat, units: Units, who: string): string {
  const m = metersBetween(a, b)
  const n = units === 'yards' ? m / 1609.344 : m / 1000
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units === 'yards' ? 'mi' : 'km'} from ${who}`
}

/**
 * The caddy's plan in a few words, for the Caddy Log: "Driver · favor the
 * left", "7 Iron · aim 6 yd left of the middle", "8 Iron to the middle".
 */
export function planWords(
  club: string | undefined,
  plan: { kind: 'approach' | 'tee'; shift: number; exact: boolean; toFairway?: boolean } | undefined,
  units: Units,
  target: boolean,
): string | undefined {
  if (!club) return undefined
  if (target) return `${club} to my target`
  if (!plan || Math.abs(plan.shift) < 3) return plan?.kind === 'tee' ? `${club}, ${plan.toFairway ? 'at the fairway target' : 'down the middle'}` : `${club} to the middle`
  const side = plan.shift > 0 ? 'right' : 'left'
  if (!plan.exact) return `${club}, favor the ${side} side`
  const n = units === 'yards' ? Math.round(Math.abs(plan.shift)) : Math.round(Math.abs(plan.shift) * 0.9144)
  if (plan.kind === 'tee') return `${club}, ${side} side of the fairway`
  return n >= 12 ? `${club}, ${side} edge of the green` : `${club}, aim ${n} ${unitShort(units)} ${side}`
}

/** Over or under par with a true minus sign: +4, E, −1. */
export const signedPar = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `\u2212${-n}`)
