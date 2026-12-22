import { defaultBag } from './bag'
import type { Club } from './types'

/** The club everyone knows their distance with. */
export const YARDSTICK = '7 Iron'
export const MIN_SEVEN = 60
export const MAX_SEVEN = 230

/**
 * A starting bag from one number: the typical bag stretched or shrunk to fit
 * your 7 iron, to the nearest 5 yards. An estimate, and called one on screen.
 */
export function bagFromSeven(seven: number, bag: Club[] = defaultBag()): Club[] {
  const usual = defaultBag().find((c) => c.name === YARDSTICK)!.carry
  const k = Math.min(MAX_SEVEN, Math.max(MIN_SEVEN, seven)) / usual
  const typical = new Map(defaultBag().map((c) => [c.id, c.carry]))
  return bag.map((c) => {
    const base = typical.get(c.id)
    if (base === undefined) return c
    return { ...c, carry: c.name === YARDSTICK ? Math.round(seven) : Math.round((base * k) / 5) * 5 }
  })
}
