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
  club: Club
  /** The next club down, when the shot sits between two clubs. */
  alternative?: Club
  /** Carry minus distance, in yards: positive means the club flies past. */
  margin: number
}

/**
 * Picks the shortest club that carries the distance. When the next club down
 * comes up short by no more than `betweenYards`, it is offered as a choice.
 */
export function suggestClub(
  bag: Club[],
  yards: number,
  betweenYards = 6,
): ClubAdvice | undefined {
  const clubs = bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => a.carry - b.carry)
  if (clubs.length === 0) return undefined
  const idx = clubs.findIndex((c) => c.carry >= yards)
  if (idx === -1) {
    const longest = clubs[clubs.length - 1]
    return { club: longest, margin: longest.carry - yards }
  }
  const club = clubs[idx]
  const below = idx > 0 ? clubs[idx - 1] : undefined
  return {
    club,
    alternative: below && yards - below.carry <= betweenYards ? below : undefined,
    margin: club.carry - yards,
  }
}
