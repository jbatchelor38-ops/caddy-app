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
}

const PUTT_OR_CHIP_YARDS = 15
const PITCH_YARDS = 40

/**
 * Club advice for a shot of `yards` carry.
 * - Inside 15 yd: putter or chip. Inside 40 yd (and short of the shortest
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
  const clubs = bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => a.carry - b.carry)
  if (clubs.length === 0) return undefined
  const shortest = clubs[0]
  const longest = clubs[clubs.length - 1]

  if (yards <= PUTT_OR_CHIP_YARDS) return { label: 'Putter or chip', kind: 'putt' }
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
