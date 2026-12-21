/**
 * Part swings and the club for a yardage. Short shots are where a 25
 * handicap loses most, and a wedge hit at three set swing lengths covers
 * the distances no full swing does. The shares are the usual starting
 * points for the "clock" system (lead arm at 10:30, 9:00 and 7:30); every
 * golfer's are a little different, so they're offered as numbers to check
 * on the range, not facts.
 */
import { clubCode, isWedge } from './learning'
import type { Club } from './types'

export interface Swing {
  key: 'three-quarter' | 'half' | 'quarter'
  name: string
  /** Where the lead arm stops on the backswing, as a clock face. */
  clock: string
  /** Share of a full swing's carry. */
  share: number
}

export const SWINGS: Swing[] = [
  { key: 'three-quarter', name: 'Three-quarter', clock: '10:30', share: 0.85 },
  { key: 'half', name: 'Half', clock: '9:00', share: 0.68 },
  { key: 'quarter', name: 'Quarter', clock: '7:30', share: 0.45 },
]

/** Below this a part swing is a chip or a pitch, not a yardage. */
export const MIN_PART_YARDS = 20

export interface WedgeRow {
  club: Club
  /** Full swing carry used here. */
  full: number
  /** Carry for each swing in SWINGS, in the same order. */
  part: number[]
}

/** Part-swing carries for each wedge, longest wedge first. */
export function wedgeChart(clubs: { club: Club; carry: number }[]): WedgeRow[] {
  return clubs
    .filter((c) => isWedge(c.club.name) && c.carry > 0)
    .sort((a, b) => b.carry - a.carry)
    .map((c) => ({ club: c.club, full: c.carry, part: SWINGS.map((s) => Math.round(c.carry * s.share)) }))
}

export interface ClubChoice {
  club: Club
  /** Missing for a full swing. */
  swing?: Swing
  carry: number
}

export interface ClubFor {
  best: ClubChoice
  /** The next nearest choice when the yardage falls between two. */
  other?: ClubChoice
  /** Yards the best choice carries past (+) or short of (−) the target. */
  off: number
}

/**
 * The club for a carry. Full swings with every club, and part swings with
 * the wedges; a full swing wins a near tie, since it's the more repeatable
 * shot. Putters are left out.
 */
export function clubFor(yards: number, clubs: { club: Club; carry: number }[]): ClubFor | undefined {
  if (!(yards > 0)) return undefined
  const options: ClubChoice[] = []
  for (const c of clubs) {
    if (c.carry <= 0 || clubCode(c.club.name) === 'putter') continue
    options.push({ club: c.club, carry: c.carry })
    if (isWedge(c.club.name)) {
      SWINGS.forEach((s) => {
        const carry = Math.round(c.carry * s.share)
        if (carry >= MIN_PART_YARDS) options.push({ club: c.club, swing: s, carry })
      })
    }
  }
  if (!options.length) return undefined
  // Part swings must be clearly closer to beat a full one.
  const cost = (o: ClubChoice) => Math.abs(o.carry - yards) + (o.swing ? 3 : 0)
  options.sort((a, b) => cost(a) - cost(b) || b.carry - a.carry)
  const best = options[0]
  const other = options.find((o) => (o.carry - yards) * (best.carry - yards) < 0 && Math.abs(o.carry - yards) <= 10)
  return { best, other: best.carry === yards ? undefined : other, off: best.carry - yards }
}

export const choiceName = (c: ClubChoice) => (c.swing ? `${c.swing.name.toLowerCase()} ${c.club.name}` : `full ${c.club.name}`)
