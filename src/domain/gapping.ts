/**
 * Club gapping: lines the bag up by carry and finds the holes (two clubs
 * far apart, so some distances have no full swing) and the overlaps (two
 * clubs that fly the same distance, so one is wasted). Rule-based, worked
 * out on the phone.
 */
import { clubCode, isWedge, rollYards, statsForClub } from './learning'
import type { ClubStats } from './learning'
import type { Club } from './types'

/** Good shots needed before a club's tracked carry is used. */
export const MIN_GAP_SHOTS = 5
/** Closer than this and two clubs do the same job. */
export const OVERLAP_YARDS = 6
/** The rules allow 14 clubs, putter included. */
export const MAX_CLUBS = 14

export type GapKind = 'ok' | 'overlap' | 'wide' | 'big'

export interface GapClub {
  club: Club
  /** The carry used here: the bag's number, or your tracked one. */
  carry: number
  /** Set when the carry comes from your logged shots. */
  tracked?: { shots: number; roll: number }
}

export interface Gap {
  longer: GapClub
  shorter: GapClub
  yards: number
  kind: GapKind
  /** Largest gap that still counts as normal between these two. */
  limit: number
}

export interface GapIssue {
  kind: 'overlap' | 'wide' | 'big' | 'short-end' | 'too-many'
  title: string
  text: string
}

export interface GapReport {
  clubs: GapClub[]
  gaps: Gap[]
  issues: GapIssue[]
  /** Average gap between neighbours, yards. */
  averageGap?: number
  /** Clubs in the bag, putter included (counted as one if not listed). */
  count: number
  /** How many clubs used a tracked carry. */
  trackedCount: number
}

const isWood = (name: string) => /^(driver|\d+w|\d*h)$/.test(clubCode(name))
const isLongIron = (name: string) => /^[1-4]i$/.test(clubCode(name))

/**
 * Roll to take off a GPS distance to get carry. Uses the learning rules
 * where they exist; woods, hybrids and long irons get the caddy's usual
 * allowance, so their number is rougher.
 */
export function rollFor(name: string): number {
  const r = rollYards(name)
  if (r !== undefined) return r
  const code = clubCode(name)
  if (code === 'driver' || /^\d+w$/.test(code)) return 20
  return 12
}

/**
 * How far apart two neighbours can be before it's a hole. Woods and hybrids
 * are naturally spread further; irons and wedges should sit about 10–15
 * yards apart.
 */
export function gapLimit(longer: Club, shorter: Club): number {
  if (isWood(longer.name) && (isWood(shorter.name) || isLongIron(shorter.name))) return 28
  if (isWood(longer.name)) return 24
  return 18
}

export function classify(yards: number, limit: number): GapKind {
  if (yards < OVERLAP_YARDS) return 'overlap'
  if (yards > limit * 1.5) return 'big'
  if (yards > limit) return 'wide'
  return 'ok'
}

/**
 * The gapping report. `useShots` swaps in your tracked carry (the middle of
 * your good shots, less roll) for any club with enough logged shots.
 */
export function gapReport(bag: Club[], stats: ClubStats[], useShots: boolean): GapReport {
  const inBag = bag.filter((c) => c.enabled)
  const hasPutter = inBag.some((c) => clubCode(c.name) === 'putter')
  const clubs: GapClub[] = inBag
    .filter((c) => clubCode(c.name) !== 'putter' && c.carry > 0)
    .map((club) => {
      const s = useShots ? statsForClub(stats, club) : undefined
      if (s && s.count >= MIN_GAP_SHOTS && s.middle > 0) {
        const roll = rollFor(club.name)
        const carry = Math.round(s.middle - roll)
        if (carry > 20) return { club, carry, tracked: { shots: s.count, roll } }
      }
      return { club, carry: club.carry }
    })
    .sort((a, b) => b.carry - a.carry || b.club.carry - a.club.carry)

  const gaps: Gap[] = []
  for (let i = 0; i + 1 < clubs.length; i++) {
    const longer = clubs[i]
    const shorter = clubs[i + 1]
    const yards = longer.carry - shorter.carry
    const limit = gapLimit(longer.club, shorter.club)
    gaps.push({ longer, shorter, yards, limit, kind: classify(yards, limit) })
  }

  const count = inBag.length + (hasPutter ? 0 : 1)
  const issues: GapIssue[] = []
  const full = count >= MAX_CLUBS
  const names = new Set(inBag.map((c) => clubCode(c.name)))
  for (const g of gaps) {
    const a = g.longer.club.name
    const b = g.shorter.club.name
    if (g.kind === 'overlap') {
      issues.push({
        kind: 'overlap',
        title: `${a} and ${b} overlap`,
        text: g.yards <= 0
          ? `Your ${b} goes as far as your ${a}. Check both on the range: one of them may be mis-entered, or one could make way for a club that fills a gap.`
          : `Only ${g.yards} yd apart, so they do the same job. Check both on the range, or think about swapping one for a club that fills a gap.`,
      })
    } else if (g.kind === 'wide' || g.kind === 'big') {
      const mid = Math.round((g.longer.carry + g.shorter.carry) / 2)
      const fill = fillName(g, names)
      issues.push({
        kind: g.kind,
        title: `${g.kind === 'big' ? 'Big gap' : 'Gap'}: ${a} to ${b}`,
        text: `${g.yards} yd from ${g.longer.carry} to ${g.shorter.carry}, so shots around ${mid} yd fall between full swings. ${
          full
            ? `Your bag is full, so practice a smooth three-quarter ${a} for that distance.`
            : `${fill ? `A ${fill} carrying about ${mid}` : `A club carrying about ${mid}`} would fill it, or practice a three-quarter ${a}.`
        }`,
      })
    }
  }

  const shortest = clubs[clubs.length - 1]
  if (shortest && shortest.carry > 70) {
    issues.push({
      kind: 'short-end',
      title: `Nothing shorter than ${shortest.carry} yd`,
      text: `Every shot from about 40 to ${shortest.carry - 10} yd is a part swing with your ${shortest.club.name}. ${
        !full && !names.has('lw') && isWedge(shortest.club.name) ? 'A lob wedge, or ' : ''
      }A practiced half swing you trust makes those simple.`,
    })
  }
  if (count > MAX_CLUBS) {
    issues.push({
      kind: 'too-many',
      title: `${count} clubs in the bag`,
      text: `The rules allow ${MAX_CLUBS}, putter included. Switch off ${count - MAX_CLUBS} on the Game tab: an overlapping club is the easiest to drop.`,
    })
  }

  const averageGap = gaps.length ? Math.round(gaps.reduce((a, g) => a + g.yards, 0) / gaps.length) : undefined
  return { clubs, gaps, issues, averageGap, count, trackedCount: clubs.filter((c) => c.tracked).length }
}

/** The club that usually sits in a gap, when it's an obvious one. */
function fillName(g: Gap, have: Set<string>): string | undefined {
  const a = clubCode(g.longer.club.name)
  const b = clubCode(g.shorter.club.name)
  if (a === 'pw' && b === 'sw' && !have.has('gw')) return 'gap wedge'
  if (a === 'driver' && /^(5w|7w|\d*h|\d+i)$/.test(b) && !have.has('3w')) return 'fairway wood'
  if (/^(\d+w)$/.test(a) && /^\d+i$/.test(b)) return 'hybrid'
  return undefined
}
