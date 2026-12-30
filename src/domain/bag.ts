import { clubCode } from './learning'
import type { Club } from './types'

const DEFAULTS: [string, number][] = [
  ['Driver', 230],
  ['3 Wood', 210],
  ['Hybrid', 190],
  ['5 Iron', 175],
  ['6 Iron', 165],
  ['7 Iron', 155],
  ['8 Iron', 145],
  ['9 Iron', 135],
  ['PW', 120],
  ['GW', 105],
  ['SW', 85],
  ['LW', 65],
]

export function defaultBag(): Club[] {
  return DEFAULTS.map(([name, carry], i) => ({
    id: `club-${i}`,
    name,
    carry,
    enabled: true,
  }))
}

export const isPutter = (c: Pick<Club, 'name'>): boolean => clubCode(c.name) === 'putter'

/** Your putter. Few people list one in the bag, since it has no carry, but everybody has one. */
export const putterOf = (bag: Club[]): Club => bag.find(isPutter) ?? { id: 'putter', name: 'Putter', carry: 0, enabled: true }

/** The clubs to pick from for a shot by the green, the putter always among them. */
export const withPutter = (clubs: Club[], bag: Club[] = clubs): Club[] => (clubs.some(isPutter) ? clubs : [...clubs, putterOf(bag)])

/** The club a chip is taken to be until you say otherwise: your shortest one that isn't the putter. */
export const chipClub = (bag: Club[]): Club | undefined =>
  bag.filter((c) => c.enabled && c.carry > 0 && !isPutter(c)).sort((a, b) => a.carry - b.carry)[0]

export interface ClubAdvice {
  /** What to show, e.g. "8 Iron", "8 Iron or 7 Iron", "Lay up: 3 Wood". */
  label: string
  club?: Club
  /** The other club when the shot sits between two. */
  alternative?: Club
  kind: 'full' | 'between' | 'layup' | 'driver' | 'pitch' | 'putt'
}

export interface AdviceOptions {
  /** True when the player is on the tee box, where Driver is the play. */
  onTee?: boolean
  /** Yards either side of a carry that still count as "between clubs". */
  betweenYards?: number
  /** On the green or its fringe, however far the middle is. */
  byGreen?: boolean
}

const PUTT_OR_CHIP_YARDS = 15
const PITCH_YARDS = 40

/**
 * Club advice for a shot of `yards` carry.
 * - Inside 15 yd, or on the fringe: putter or chip. Inside 40 yd (and short of the shortest
 *   club): a pitch with the shortest wedge.
 * - In range: the club whose carry is closest, with the other neighbour
 *   offered when the shot sits between two clubs.
 * - Out of range: Driver off the tee, otherwise lay up with the longest club
 *   that isn't the driver.
 */
export function suggestClub(
  bag: Club[],
  yards: number,
  options: AdviceOptions = {},
): ClubAdvice | undefined {
  const between = options.betweenYards ?? 6
  const clubs = bag.filter((c) => c.enabled && c.carry > 0 && !isPutter(c)).sort((a, b) => a.carry - b.carry)
  if (clubs.length === 0) return undefined
  const shortest = clubs[0]
  const longest = clubs[clubs.length - 1]

  if (options.byGreen || yards <= PUTT_OR_CHIP_YARDS) return { label: 'Putter or chip', kind: 'putt' }
  if (yards <= PITCH_YARDS && yards < shortest.carry - between) {
    return { label: `Pitch: ${shortest.name}`, club: shortest, kind: 'pitch' }
  }
  if (yards > longest.carry + between) {
    if (options.onTee) return { label: longest.name, club: longest, kind: 'driver' }
    const layup = clubs.filter((c) => !/driver/i.test(c.name)).pop() ?? longest
    return { label: `Lay up: ${layup.name}`, club: layup, kind: 'layup' }
  }

  const byCloseness = clubs
    .map((c) => ({ c, off: Math.abs(c.carry - yards) }))
    .sort((a, b) => a.off - b.off || b.c.carry - a.c.carry)
  const best = byCloseness[0].c
  const i = clubs.indexOf(best)
  // The neighbour on the other side of the distance.
  const other = best.carry >= yards ? clubs[i - 1] : clubs[i + 1]
  if (other && Math.abs(other.carry - yards) <= between && Math.abs(best.carry - yards) > 1) {
    return { label: `${best.name} or ${other.name}`, club: best, alternative: other, kind: 'between' }
  }
  return { label: best.name, club: best, kind: 'full' }
}
