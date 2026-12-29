import { greenMiddle, yardsBetween } from '../geo/geo'
import { alongAcross } from './strategy'
import type { Hole, LngLat } from './types'

/** This close to the tee, you're on it. */
const ON_TEE_YARDS = 30
/** The phone is often in the cart, on a path beside or behind the tee box. */
const CART_YARDS = 60
/** Farther toward the green than this, it's a ball you've already hit, not the cart. */
const AHEAD_YARDS = 15

/** The phone is on the tee, or in the cart beside it. */
export function atTee(hole: Pick<Hole, 'tee' | 'green'>, phone: LngLat | undefined): boolean {
  if (!phone || !hole.tee) return false
  const away = yardsBetween(phone, hole.tee)
  if (away < ON_TEE_YARDS) return true
  const middle = greenMiddle(hole.green)
  return Boolean(middle && away < CART_YARDS && alongAcross(hole.tee, middle, phone).along < AHEAD_YARDS)
}
