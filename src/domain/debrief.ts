import { isGreenInRegulation, upDownResult } from './scoring'
import { SG_CATEGORIES, typicalAtLevel } from './strokesGained'
import type { HoleSG, SGCategory } from './strokesGained'
import type { Hole, HoleScore } from './types'

/**
 * The caddy's look back at one finished round: the score against your
 * target, where the strokes went, and one thing to practice.
 */

export interface Leak {
  /** "Penalties", "Three-putts", "Big numbers". */
  title: string
  /** About how many strokes it cost. */
  strokes: number
  /** Plain words: "2 penalties: 2 strokes". */
  detail: string
}

export interface SGLine {
  category: SGCategory
  /** Better (+) or worse (−) than a typical golfer at your handicap, over the holes that could be measured. */
  vsLevel: number
  holes: number
}

export interface Debrief {
  strokes: number
  par: number
  played: number
  /** Net par: par plus your handicap strokes on these holes, when known. A good day; most rounds land a few over it. */
  target?: number
  counts: {
    birdies: number
    pars: number
    bogeys: number
    doubles: number
    threePutts: number
    penalties: number
    fairways: { hit: number; chances: number }
    greens: { hit: number; chances: number }
    upDown: { made: number; chances: number }
  }
  /** Where the strokes went, biggest first. Only what cost something. */
  leaks: Leak[]
  /** Strokes gained against golfers at your handicap, where enough holes had the details. */
  sg: SGLine[]
  /** Your best hole against your par there (par plus your strokes), hardest first when tied. */
  best?: { index: number; hole: Hole; strokes: number; given: number }
  /** One thing to work on before next time. */
  practice?: string
}

export const SG_NAMES: Record<SGCategory, string> = {
  offTee: 'Off the tee',
  approach: 'Approach shots',
  shortGame: 'Around the green',
  putting: 'Putting',
}

const PRACTICE: Record<string, string> = {
  putting: 'Lag putting: from 30 to 40 feet, try to stop every putt inside 3 feet. Fewer three-putts are easy strokes saved.',
  shortGame: 'Chipping: from just off the green, land 20 balls a yard onto the green and let them roll out. Use the least loft that carries the fringe.',
  approach: 'Approach shots: take one more club than you think and aim at the middle of the green, not the flag. Most amateur misses come up short.',
  offTee: 'Tee shots: pick a club you keep in play, like your 3 Wood or Hybrid, and practice hitting it at a target.',
  penalties: 'Keeping it in play: on holes with water or out of bounds, take the club in your game plan that stays short or away from it.',
  big: 'After a bad shot, get back in play first: punch out to the fairway instead of the hero shot. That turns triples into bogeys.',
}


/** Your handicap strokes on each hole, hardest holes first (Course Handicap for exactly these holes). */
function strokesGiven(holes: Hole[], total: number): number[] {
  const n = holes.length
  if (!n || total <= 0) return holes.map(() => 0)
  const order = holes.map((h, i) => ({ i, hcp: h.handicap ?? 99 })).sort((a, b) => a.hcp - b.hcp || a.i - b.i)
  const rank = new Array<number>(n)
  order.forEach((o, r) => (rank[o.i] = r))
  return holes.map((_, i) => Math.floor(total / n) + (rank[i] < total % n ? 1 : 0))
}

export function debriefRound(p: {
  holes: Hole[]
  scores: HoleScore[]
  /** Strokes gained for each hole, where it could be worked out. */
  sg?: (HoleSG | undefined)[]
  /** Your Course Handicap for these holes and tees. */
  courseStrokes?: number
  /** Your handicap index, to compare strokes gained against golfers like you. */
  index?: number
}): Debrief {
  const c: Debrief['counts'] = {
    birdies: 0,
    pars: 0,
    bogeys: 0,
    doubles: 0,
    threePutts: 0,
    penalties: 0,
    fairways: { hit: 0, chances: 0 },
    greens: { hit: 0, chances: 0 },
    upDown: { made: 0, chances: 0 },
  }
  let strokes = 0
  let par = 0
  let played = 0
  let longPlayed = 0
  let extraPutts = 0
  let bigExtra = 0
  let bigHoles = 0
  let best: Debrief['best']
  const given = strokesGiven(p.holes, p.courseStrokes ?? 0)
  p.holes.forEach((hole, i) => {
    const s = p.scores[i]
    if (!s?.strokes) return
    played++
    if (hole.par >= 4) longPlayed++
    strokes += s.strokes
    par += hole.par
    const d = s.strokes - hole.par
    if (d <= -1) c.birdies++
    else if (d === 0) c.pars++
    else if (d === 1) c.bogeys++
    else c.doubles++
    // Past net double bogey (the most that counts for a handicap), the extra
    // shots are the ones a better decision saves.
    const net = d - given[i]
    if (net >= 3) {
      bigHoles++
      bigExtra += net - 2
    }
    c.penalties += s.penalties ?? 0
    if (s.putts !== undefined && s.putts <= s.strokes) {
      c.greens.chances++
      if (isGreenInRegulation(hole, s)) c.greens.hit++
      if (s.putts >= 3) {
        c.threePutts++
        extraPutts += s.putts - 2
      }
    }
    if (hole.par > 3 && s.fairway) {
      c.fairways.chances++
      if (s.fairway === 'hit') c.fairways.hit++
    }
    const ud = upDownResult(hole, s)
    if (ud !== undefined) {
      c.upDown.chances++
      if (ud) c.upDown.made++
    }
    const hard = (h: Hole) => h.handicap ?? 99
    const bestNet = best && best.strokes - best.hole.par - best.given
    if (!best || net < bestNet! || (net === bestNet && hard(hole) < hard(best.hole)))
      best = { index: i, hole, strokes: s.strokes, given: given[i] }
  })

  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const leaks: Leak[] = []
  if (c.penalties) leaks.push({ title: 'Penalties', strokes: c.penalties, detail: 'Water, out of bounds and drops' })
  if (extraPutts) leaks.push({ title: 'Three-putts', strokes: extraPutts, detail: plural(c.threePutts, 'three-putt') })
  if (bigExtra) leaks.push({ title: 'Big numbers', strokes: bigExtra, detail: `${plural(bigHoles, 'hole')} past ${p.courseStrokes ? 'net ' : ''}double bogey` })
  leaks.sort((a, b) => b.strokes - a.strokes)

  // Strokes gained against golfers at your level, scaled to the holes that had the details.
  const sg: SGLine[] = []
  if (p.sg && p.index !== undefined) {
    const typical = typicalAtLevel(p.index)
    for (const k of SG_CATEGORIES) {
      const hs = p.sg.filter((h): h is HoleSG => Boolean(h && h[k] !== undefined && (k !== 'offTee' || h.long)))
      // Worth a read once at least half the holes it could cover had the details.
      const could = k === 'offTee' ? longPlayed : played
      if (hs.length < Math.max(3, Math.ceil(could / 2))) continue
      const total = hs.reduce((a, h) => a + h[k]!, 0)
      // The typical figure is for a full round: 14 tee shots, 18 holes otherwise.
      const share = hs.length / (k === 'offTee' ? 14 : 18)
      sg.push({ category: k, vsLevel: Math.round((total - typical[k] * share) * 10) / 10, holes: hs.length })
    }
  }

  // One thing to practice: the part that cost the most.
  let practice: string | undefined
  const worstSG = sg.filter((l) => l.vsLevel <= -1).sort((a, b) => a.vsLevel - b.vsLevel)[0]
  const topLeak = leaks[0]
  if (worstSG && (!topLeak || -worstSG.vsLevel >= topLeak.strokes)) practice = PRACTICE[worstSG.category]
  else if (topLeak && topLeak.strokes >= 2) practice = PRACTICE[topLeak.title === 'Penalties' ? 'penalties' : topLeak.title === 'Three-putts' ? 'putting' : 'big']
  else if (c.upDown.chances >= 4 && c.upDown.made / c.upDown.chances < 0.2) practice = PRACTICE.shortGame
  else if (c.fairways.chances >= 5 && c.fairways.hit / c.fairways.chances < 0.3) practice = PRACTICE.offTee

  const target = p.courseStrokes !== undefined && played === p.holes.length ? par + p.courseStrokes : undefined
  return { strokes, par, played, target, counts: c, leaks, sg, best, practice }
}
