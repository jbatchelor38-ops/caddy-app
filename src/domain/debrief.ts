import { isMishit, TAG_NAMES } from './caddyLog'
import type { LogEntry } from './caddyLog'
import { isGreenInRegulation, upDownResult } from './scoring'
import { SG_CATEGORIES, typicalAtLevel } from './strokesGained'
import type { HoleSG, SGCategory } from './strokesGained'
import type { PracticeArea } from './practice'
import type { Hole, HoleScore, Shot } from './types'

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
  /** The practice games that go with it. */
  practiceArea?: PracticeArea
  /** What went well, the best news first. Each one points at something recorded. */
  well: string[]
  /** What your tracked shots and notes add. Facts, not causes. */
  shots: string[]
}

export const SG_NAMES: Record<SGCategory, string> = {
  offTee: 'Off the tee',
  approach: 'Approach shots',
  shortGame: 'Around the green',
  putting: 'Putting',
}

const PRACTICE: Record<SGCategory | 'penalties' | 'big', string> = {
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
  /** The round's shots tracked in the app, and its Caddy Log. */
  shots?: Shot[]
  log?: LogEntry[]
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
  let area: keyof typeof PRACTICE | undefined
  const worstSG = sg.filter((l) => l.vsLevel <= -1).sort((a, b) => a.vsLevel - b.vsLevel)[0]
  const topLeak = leaks[0]
  if (worstSG && (!topLeak || -worstSG.vsLevel >= topLeak.strokes)) area = worstSG.category
  else if (topLeak && topLeak.strokes >= 2) area = topLeak.title === 'Penalties' ? 'penalties' : topLeak.title === 'Three-putts' ? 'putting' : 'big'
  else if (c.upDown.chances >= 4 && c.upDown.made / c.upDown.chances < 0.2) area = 'shortGame'
  else if (c.fairways.chances >= 5 && c.fairways.hit / c.fairways.chances < 0.3) area = 'offTee'

  const target = p.courseStrokes !== undefined && played === p.holes.length ? par + p.courseStrokes : undefined
  return {
    strokes,
    par,
    played,
    target,
    counts: c,
    leaks,
    sg,
    best,
    practice: area && PRACTICE[area],
    // Penalties come off the tee more than anywhere; a big number has no one drill.
    practiceArea: area === 'big' ? undefined : area === 'penalties' ? 'offTee' : area,
    well: wentWell({ holes: p.holes, scores: p.scores, given, counts: c, sg, played, target, strokes }),
    shots: shotReads(p.shots ?? [], p.log ?? []),
  }
}

/** The good news, from the card. Nothing is said about a stat that wasn't entered. */
function wentWell(p: { holes: Hole[]; scores: HoleScore[]; given: number[]; counts: Debrief['counts']; sg: SGLine[]; played: number; target?: number; strokes: number }): string[] {
  const { counts: c } = p
  const out: string[] = []
  if (p.target !== undefined && p.strokes <= p.target) out.push(p.strokes < p.target ? `You beat your net par by ${p.target - p.strokes}.` : 'You played right to your net par.')
  const best = p.sg.filter((l) => l.vsLevel >= 1).sort((a, b) => b.vsLevel - a.vsLevel)[0]
  if (best) out.push(`${SG_NAMES[best.category]}, you gained about ${best.vsLevel} strokes on golfers at your level.`)
  // The hole after a bad one, played to your own par or better.
  let bad = 0
  let back = 0
  p.holes.forEach((h, i) => {
    const s = p.scores[i]?.strokes
    const next = p.scores[i + 1]?.strokes
    if (!s || !next || s - h.par - p.given[i] < 2) return
    bad++
    if (next - p.holes[i + 1].par - p.given[i + 1] <= 0) back++
  })
  if (back >= 2 && back / bad >= 0.5) out.push(`You bounced back: after ${bad} bad holes, the next one was at your ${p.given.some(Boolean) ? 'net ' : ''}par or better ${back} times.`)
  if (c.greens.chances >= 9 && c.threePutts === 0) out.push(`No three-putts in ${c.greens.chances} holes.`)
  if (c.upDown.chances >= 3 && c.upDown.made / c.upDown.chances >= 0.4) out.push(`You got up and down ${c.upDown.made} of ${c.upDown.chances} times.`)
  if (c.fairways.chances >= 5 && c.fairways.hit / c.fairways.chances >= 0.6) out.push(`You hit ${c.fairways.hit} of ${c.fairways.chances} fairways.`)
  if (c.birdies) out.push(`${c.birdies === 1 ? 'A birdie' : `${c.birdies} birdies`} on the card.`)
  return out.slice(0, 3)
}

/** Fewer tracked swings than this don't describe a round. */
const MIN_ROUND_SHOTS = 5

/**
 * Strikes, and how the caddy's club worked out, from what was recorded. It
 * says what happened next to what was picked, and leaves the why to you.
 */
function shotReads(shots: Shot[], log: LogEntry[]): string[] {
  const out: string[] = []
  const full = shots.filter((s) => !s.partial && s.to)
  const noted = new Map(log.filter((e) => e.shotId).map((e) => [e.shotId!, e]))
  const poor = (s: Shot) => Boolean(s.excluded || (noted.has(s.id) && isMishit(noted.get(s.id)!)))
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  if (full.length >= MIN_ROUND_SHOTS) {
    const bad = full.filter(poor)
    const by = new Map<string, number>()
    for (const s of bad) by.set(s.clubName, (by.get(s.clubName) ?? 0) + 1)
    const most = [...by].sort((a, b) => b[1] - a[1])[0]
    out.push(
      bad.length
        ? `Strikes: ${bad.length} of ${full.length} tracked shots ${bad.length === 1 ? 'was a mishit' : 'were mishits'}${most && most[1] >= 2 ? `, ${most[1]} of them with your ${most[0]}` : ''}.`
        : `Strikes: none of your ${full.length} tracked shots was marked a mishit.`,
    )
  }
  const same = (s: Shot) => s.advised!.trim().toLowerCase() === s.clubName.trim().toLowerCase()
  const told = full.filter((s) => s.advised)
  if (told.length >= MIN_ROUND_SHOTS) {
    const took = told.filter(same)
    out.push(`Club choice: you took the caddy's club on ${took.length} of ${told.length} tracked shots${took.length ? `, and ${took.filter((s) => !poor(s)).length} of those were clean` : ''}.`)
  }
  // A different club, and a note that says it found water or went out of bounds.
  for (const s of told) {
    const e = noted.get(s.id)
    const trouble = e?.tags.find((t) => t === 'water' || t === 'ob')
    if (trouble && !same(s)) out.push(`Hole ${s.hole}: the caddy had ${s.advised}, you hit ${s.clubName}, and your note says ${trouble === 'water' ? 'water' : 'out of bounds or lost'}.`)
  }
  const loose = log.filter((e) => !e.shotId && e.kind !== 'putt')
  const tags = new Map<string, number>()
  for (const e of loose) for (const t of e.tags) if (t !== 'good') tags.set(TAG_NAMES[t], (tags.get(TAG_NAMES[t]) ?? 0) + 1)
  const top = [...tags].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])[0]
  if (top) out.push(`Notes: \u201c${top[0]}\u201d came up ${top[1]} times in ${plural(loose.length, 'note')}.`)
  return out.slice(0, 4)
}
