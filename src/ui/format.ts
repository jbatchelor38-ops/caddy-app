import type { ShotPlan } from '../domain/strategy'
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

/** Yards in the user's units, rounded. */
export function inUnits(yards: number, units: Units) {
  return units === 'yards' ? Math.round(yards) : Math.round(yards * 0.9144)
}

/** "Aim 6 yd left of the middle: your 7 Iron misses right, water right of the green." */
export function planSentence(plan: ShotPlan, units: Units, spot: 'middle' | 'front' | 'back'): string {
  const why = plan.reasons.length ? `: ${plan.reasons.join(', ')}` : ''
  const n = Math.abs(plan.shift)
  const side = plan.shift > 0 ? 'right' : 'left'
  const d = (y: number) => `${inUnits(y, units)} ${unitShort(units)}`
  const amount = `${d(n)} ${side}`
  if (plan.kind === 'approach') {
    if (n < 3) return `Aim at the ${spot} of the green${why}.`
    if (n >= 12) return `Aim at the ${side} edge of the green${why}.`
    return `Aim ${amount} of the ${spot}${why}.`
  }
  const lands = `Your ${plan.club} lands about ${d(plan.yards)} from you`
  // It may be a dogleg: say which side, not a spot on the straight line.
  if (!plan.exact) return n < 3 ? `${lands}.` : `Favor the ${side} side${why}. ${lands}.`
  const leaves = plan.leaves !== undefined ? `, leaving about ${d(plan.leaves)}` : ''
  const ref = plan.toFairway ? 'your fairway target' : 'the line to the green'
  if (n < 3) return `${lands}${leaves}. Aim at ${plan.toFairway ? 'your fairway target' : 'the green'}${why}.`
  return `${lands}${leaves}. Aim ${amount} of ${ref}${why}.`
}
