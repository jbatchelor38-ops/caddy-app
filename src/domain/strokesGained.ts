import { offGreen } from './green'
import type { FairwayResult, Hole, HoleScore, LngLat, Shot } from './types'

/**
 * Strokes gained: how many strokes each part of your game gains or loses
 * against a baseline, per round. The baseline is the average number of
 * strokes a PGA Tour player takes to hole out from a spot, from Mark
 * Broadie's published tables (Every Shot Counts, 2014), rounded. Every
 * amateur loses strokes to it; the useful part is which category loses
 * the most.
 */

export type Lie = 'tee' | 'fairway' | 'rough' | 'sand' | 'recovery'

// Yards 20, 40, ... 600. Tee shots only start from 100 yards.
const STEP = 20
const TABLE: Record<Exclude<Lie, 'tee'>, number[]> = {
  fairway: [2.4, 2.6, 2.7, 2.75, 2.8, 2.85, 2.91, 2.98, 3.08, 3.19, 3.32, 3.45, 3.58, 3.69, 3.78, 3.84, 3.88, 3.95, 4.03, 4.11, 4.15, 4.2, 4.29, 4.4, 4.53, 4.66, 4.78, 4.86, 4.91, 4.94],
  rough: [2.59, 2.78, 2.91, 2.96, 3.02, 3.08, 3.15, 3.23, 3.31, 3.42, 3.53, 3.64, 3.74, 3.83, 3.9, 3.95, 4.02, 4.11, 4.21, 4.3, 4.34, 4.39, 4.48, 4.59, 4.72, 4.85, 4.97, 5.05, 5.1, 5.13],
  sand: [2.53, 2.82, 3.15, 3.24, 3.23, 3.21, 3.22, 3.28, 3.4, 3.55, 3.7, 3.84, 3.93, 4.0, 4.04, 4.12, 4.26, 4.41, 4.55, 4.69, 4.73, 4.78, 4.87, 4.98, 5.11, 5.24, 5.36, 5.44, 5.49, 5.52],
  recovery: [3.45, 3.5, 3.55, 3.6, 3.8, 3.78, 3.8, 3.81, 3.82, 3.87, 3.92, 3.97, 4.03, 4.1, 4.2, 4.31, 4.44, 4.56, 4.66, 4.75, 4.79, 4.84, 4.93, 5.04, 5.17, 5.3, 5.42, 5.5, 5.55, 5.58],
}
// Yards 100, 120, ... 600.
const TEE = [2.92, 2.99, 2.97, 2.99, 3.05, 3.12, 3.17, 3.25, 3.45, 3.65, 3.71, 3.79, 3.86, 3.92, 3.96, 3.99, 4.02, 4.08, 4.17, 4.28, 4.41, 4.54, 4.65, 4.74, 4.79, 4.82]
// Putts by feet.
const PUTT_FT = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30, 40, 50, 60, 90]
const PUTT = [1.0, 1.01, 1.04, 1.13, 1.23, 1.34, 1.42, 1.5, 1.56, 1.61, 1.78, 1.87, 1.98, 2.06, 2.14, 2.21, 2.4]

function interp(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0]
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1]
  let i = 1
  while (xs[i] < x) i++
  const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1])
  return ys[i - 1] + t * (ys[i] - ys[i - 1])
}

const yardsAxis = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i * STEP)

/** Average strokes to hole out from this far (yards) and this lie. */
export function expectedStrokes(lie: Lie, yards: number): number {
  if (lie === 'tee') {
    // A short par 3 off the tee plays like the same shot from the fairway.
    if (yards < 100) return expectedStrokes('fairway', yards)
    return interp(yardsAxis(100, TEE.length), TEE, yards)
  }
  const ys = TABLE[lie]
  return interp(yardsAxis(STEP, ys.length), ys, yards)
}

/** Average putts to hole out from this many feet. */
export function expectedPutts(feet: number): number {
  return interp(PUTT_FT, PUTT, feet)
}

/** Buttons for the first putt, in feet, and the length each one counts as. */
export const FIRST_PUTT_BUCKETS: { label: string; feet: number }[] = [
  { label: '<3', feet: 2 },
  { label: '3–6', feet: 5 },
  { label: '7–10', feet: 8 },
  { label: '11–20', feet: 15 },
  { label: '21–40', feet: 30 },
  { label: '40+', feet: 50 },
]

/** Shots within this of the green's middle are the short game. */
export const SHORT_GAME_YARDS = 30
/** A typical chip or pitch: 20 yards, in the rough. */
const AROUND_GREEN = expectedStrokes('rough', 20)

const lieAfterTee = (f: FairwayResult | undefined): Lie | undefined => (f === 'hit' ? 'fairway' : f ? 'rough' : undefined)

export interface HoleSG {
  /** A par 4 or 5. */
  long: boolean
  /** Par 4s and 5s with a logged tee shot only. */
  offTee?: number
  /** Needs to know where the approach started. */
  approach?: number
  shortGame: number
  putting: number
}

export type SGCategory = 'offTee' | 'approach' | 'shortGame' | 'putting'

/**
 * Splits one hole into the four categories. Needs strokes, putts and the
 * first putt's length, and on a par 4 or 5 where the tee shot finished
 * (a logged shot) and whether it found the fairway. Returns nothing when
 * any of that is missing, so a category is never guessed from nothing.
 *
 * - Penalties count against the tee shot on par 4s and 5s when it missed
 *   the fairway (where most come from), otherwise against the approach.
 * - Shots logged from within 30 yards of the green are the short game.
 *   Without logged shots, a missed green means the last shot before the
 *   putts was a chip from about 20 yards.
 */
export function holeStrokesGained(
  hole: Hole,
  score: HoleScore,
  opts: { teeYards?: number; afterTeeYards?: number; shortGameShots?: number; shortGameFromYards?: number },
): HoleSG | undefined {
  const { strokes, putts } = score
  if (!strokes || putts === undefined || putts > strokes) return undefined
  if (putts > 0 && score.firstPutt === undefined) return undefined
  const pen = score.penalties ?? 0
  const offGreen = strokes - putts
  if (offGreen < 1 + pen) return undefined
  const onGreen = putts > 0 ? expectedPutts(score.firstPutt!) : 0
  const putting = putts > 0 ? onGreen - putts : 0

  // Where the approach starts: the tee on a par 3, where the drive finished on a 4 or 5.
  const L = opts.teeYards
  let offTee: number | undefined
  let startApproach: number | undefined = L ? expectedStrokes('tee', L) : undefined
  let approachShots = offGreen
  if (hole.par >= 4) {
    const lie = lieAfterTee(score.fairway)
    const d1 = opts.afterTeeYards
    startApproach = lie && d1 !== undefined && d1 >= 1 ? expectedStrokes(lie, d1) : undefined
    // A drive in the fairway didn't cause the penalty: it goes on the approach.
    const teePen = score.fairway === 'hit' ? 0 : pen
    if (L && startApproach !== undefined) offTee = expectedStrokes('tee', L) - startApproach - 1 - teePen
    approachShots -= 1 + teePen
  }

  // Short game: shots from close to the green before the putts.
  let shortShots: number
  let shortStart: number
  if (opts.shortGameShots !== undefined) {
    shortShots = opts.shortGameShots
    shortStart = opts.shortGameFromYards !== undefined ? expectedStrokes('rough', opts.shortGameFromYards) : AROUND_GREEN
  } else {
    const gir = offGreen - pen <= hole.par - 2
    shortShots = gir ? 0 : 1
    shortStart = AROUND_GREEN
  }
  shortShots = Math.min(shortShots, Math.max(0, approachShots - (hole.par >= 4 ? 0 : 1)))
  const shortGame = shortShots ? shortStart - onGreen - shortShots : 0
  const approachEnd = shortShots ? shortStart : onGreen
  const approach = startApproach !== undefined ? startApproach - approachEnd - (approachShots - shortShots) : undefined
  return { long: hole.par >= 4, offTee, approach, shortGame, putting }
}

export interface SGSummary {
  /** Strokes gained in a round, against the tour baseline; missing until there's enough. */
  perRound: Partial<Record<SGCategory, number>>
  /** Holes behind each category. */
  holes: Record<SGCategory, number>
  /** The handicap compared against, when there is one. */
  level?: number
  /** Better (+) or worse (-) than a typical golfer at that handicap, a round, to the half stroke. */
  vsLevel: Partial<Record<SGCategory, number>>
  /** The category that costs the most compared with golfers at your level. */
  weakest?: SGCategory
}

/** Holes needed before a category shows: a round's worth (par 4s and 5s for the tee and approach). */
export const MIN_SG_HOLES: Record<SGCategory, number> = { offTee: 14, approach: 14, shortGame: 18, putting: 18 }
export const SG_CATEGORIES: SGCategory[] = ['offTee', 'approach', 'shortGame', 'putting']

/**
 * An estimate of what a typical golfer at each handicap loses to a tour pro
 * in a round. The total is worked out: the World Handicap System expects an
 * average round of about 1.04 x index + 2.4 over the course rating, and the
 * tour baseline above plays a rating-71.5 course (6,550 yards) in about 69.6.
 * The split is Mark Broadie's from Every Shot Counts (2014): approach 40%,
 * driving 28%, short game 17%, putting 15%. He found it for the best pros
 * against the field, and says putting's 15% holds between amateurs too.
 */
const TOUR_UNDER_RATING = 1.9
const SPLIT: Record<SGCategory, number> = { offTee: 0.28, approach: 0.4, shortGame: 0.17, putting: 0.15 }

export function typicalAtLevel(index: number): Record<SGCategory, number> {
  const total = Math.max(0, 1.04 * index + 2.4 + TOUR_UNDER_RATING)
  return Object.fromEntries(SG_CATEGORIES.map((k) => [k, -round1(total * SPLIT[k])])) as Record<SGCategory, number>
}

const round1 = (n: number) => Math.round(n * 10) / 10
/** The level is an estimate, so the gap to it is given to the half stroke. */
const toHalf = (n: number) => Math.round(n * 2) / 2 + 0

export function summarizeSG(holes: HoleSG[], index?: number): SGSummary {
  const perRound: SGSummary['perRound'] = {}
  const counts = { offTee: 0, approach: 0, shortGame: 0, putting: 0 }
  const mean = (vals: number[]) => vals.reduce((a, v) => a + v, 0) / vals.length
  for (const k of SG_CATEGORIES) {
    const vals = holes.map((h) => h[k]).filter((v): v is number => v !== undefined)
    counts[k] = k === 'approach' ? holes.filter((h) => h.long && h.approach !== undefined).length : vals.length
    if (counts[k] < MIN_SG_HOLES[k]) continue
    if (k === 'offTee') {
      // A par 72 has 14 par 4s and 5s.
      perRound[k] = round1(mean(vals) * 14)
    } else if (k === 'approach') {
      // Par-3 tee shots and approaches into 4s and 5s are different shots:
      // average each, then count 4 and 14 of them as in a round.
      const p3 = holes.filter((h) => !h.long && h.approach !== undefined).map((h) => h.approach!)
      const p45 = holes.filter((h) => h.long && h.approach !== undefined).map((h) => h.approach!)
      if (p3.length >= 4) perRound[k] = round1(mean(p3) * 4 + mean(p45) * 14)
    } else {
      perRound[k] = round1(mean(vals) * 18)
    }
  }
  const vsLevel: SGSummary['vsLevel'] = {}
  let weakest: SGCategory | undefined
  if (index !== undefined) {
    const typical = typicalAtLevel(index)
    const gap = (k: SGCategory) => perRound[k]! - typical[k]
    for (const k of SG_CATEGORIES) if (perRound[k] !== undefined) vsLevel[k] = toHalf(gap(k))
    const shown = SG_CATEGORIES.filter((k) => vsLevel[k] !== undefined)
    // Only name a weakest part once at least two can be compared.
    if (shown.length >= 2) weakest = shown.reduce((a, b) => (gap(b) < gap(a) ? b : a))
  }
  return { perRound, holes: counts, level: index, vsLevel, weakest }
}

/**
 * What the logged shots on one hole say: how far the tee shot left you,
 * and which shots were from close to the green.
 */
export function shotsOnHole(
  hole: Hole,
  shots: Shot[],
  green: LngLat | undefined,
  yards: (a: LngLat, b: LngLat) => number,
  cardYards?: number,
): { teeYards?: number; afterTeeYards?: number; shortGameShots?: number; shortGameFromYards?: number } {
  if (!green || !shots.length) return {}
  const ordered = shots.slice().sort((a, b) => a.at - b.at)
  const first = ordered[0]
  // The first logged shot only stands for the tee shot if it was hit from the tee.
  const fromTee = hole.tee
    ? yards(first.from, hole.tee) <= 30
    : cardYards !== undefined && Math.abs(yards(first.from, green) - cardYards) <= Math.max(25, cardYards * 0.1)
  if (!fromTee) return {}
  const next = ordered[1]
  const afterTee = next ? next.from : first.to
  // The putter from the fringe is a short-game shot: it isn't one of the putts on your card.
  const fromFringe = (s: Shot) => (offGreen(hole.green, s.from) ?? 0) > 0
  const near = ordered.filter((s) => (!/putt/i.test(s.clubName) || fromFringe(s)) && yards(s.from, green) <= SHORT_GAME_YARDS)
  return {
    teeYards: yards(first.from, green),
    afterTeeYards: afterTee ? yards(afterTee, green) : undefined,
    // Only trusted when you logged the shot that reached the green.
    ...(near.length ? { shortGameShots: near.length, shortGameFromYards: yards(near[0].from, green) } : {}),
  }
}
