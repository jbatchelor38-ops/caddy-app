import { clubCode, isWedge } from './learning'
import type { ClubStats, Depth, Side } from './learning'
import { typicalAtLevel } from './strokesGained'
import type { SGCategory } from './strokesGained'
import type { Club } from './types'

/**
 * Typical stats by handicap, from Shot Scope data published by Golf
 * Monthly (scratch, 10 and 20 handicaps, checked Dec 2026). In between
 * they're read off a straight line. Past 20 the 10-to-20 trend is carried
 * on at half the slope, since the numbers flatten out for higher handicaps.
 */
const BENCH = {
  fairwayPct: [50, 48, 45],
  girPct: [59, 32, 14],
  puttsPerRound: [29.9, 31.2, 33.4],
  upDownPct: [54, 39, 31],
  threePuttPct: [3, 7, 13],
} as const
type BenchKey = keyof typeof BENCH
/** Past the published levels the line is stopped at something believable. */
const FLOOR: Record<BenchKey, [number, number]> = {
  fairwayPct: [30, 100],
  girPct: [3, 100],
  puttsPerRound: [25, 38],
  upDownPct: [15, 100],
  threePuttPct: [0, 25],
}

export function typicalStat(key: BenchKey, index: number): number {
  const [a, b, c] = BENCH[key]
  const h = Math.max(0, index)
  const v = h <= 10 ? a + ((b - a) * h) / 10 : h <= 20 ? b + ((c - b) * (h - 10)) / 10 : c + (((c - b) / 10) * (h - 20)) / 2
  const [lo, hi] = FLOOR[key]
  return Math.min(hi, Math.max(lo, v))
}

/** About what a missed green costs: more for higher handicaps, who chip worse (0.45 at scratch to 0.65 at 25). */
export const missedGreenStrokes = (level: number) => 0.45 + 0.2 * Math.min(Math.max(level, 0), 25) / 25

export type PracticeArea = 'putting' | 'shortGame' | 'approach' | 'offTee' | 'distance' | 'wedges'

export interface Drill {
  name: string
  how: string
}

export interface PracticeFocus {
  area: PracticeArea
  title: string
  /** What in your numbers points here. */
  why: string
  /** Rough strokes a round it costs you against your next level. */
  strokes?: number
  minutes: number
  drills: Drill[]
}

export interface PracticePlan {
  /** Your handicap, rounded. */
  level?: number
  /** The level compared against: about 5 better than you, where your next strokes are. */
  goal?: number
  focus: PracticeFocus[]
  /** Every part looked at, most strokes first, for questions about one part. */
  all: Omit<PracticeFocus, 'minutes'>[]
  /** What the plan is built from, for a footnote. */
  basis: string
}

export interface PracticeInput {
  index?: number
  /** Rounds behind the round stats. */
  rounds: number
  fairwayPct?: number
  fairwaySide?: Side
  /** Fairway misses on record, both sides together. */
  fairwayMisses?: number
  girPct?: number
  greenDepth?: Depth
  greenSide?: Side
  /** Missed greens that were short and long, on record. */
  greenShort?: number
  greenLong?: number
  puttsPerRound?: number
  /** Share of holes with three putts or more (rounds played in the app). */
  threePuttPct?: number
  upDownPct?: number
  upDownChances: number
  /** Penalty strokes a round, from rounds played in the app with them entered. */
  penaltiesPerRound?: number
  /** Strokes gained a round against a tour pro, when there's enough to show it. */
  sgPerRound?: Partial<Record<SGCategory, number>>
  bag: Club[]
  clubs: ClubStats[]
  /** Yards in the app's units, for the words. */
  fmt?: (yards: number) => string
}

const AREA_TITLE: Record<PracticeArea, string> = {
  putting: 'Putting',
  shortGame: 'Chipping and pitching',
  approach: 'Approach shots',
  offTee: 'Tee shots',
  distance: 'Club up: know your real carry',
  wedges: 'Wedge distances',
}

const DRILLS: Record<PracticeArea, Drill[]> = {
  putting: [
    { name: 'Lag circle', how: 'Putt 3 balls each from 20, 30 and 40 feet. Score a point for every one that stops within 3 feet of the hole. Write down your score out of 9 and beat it next time.' },
    { name: 'Circle of six', how: 'Put 6 balls in a circle 3 feet from the hole. Make all 6, then move out to 4 feet.' },
    { name: 'Speed gate', how: 'Lay a club 18 inches behind the hole. From 10 feet, every putt must reach the hole and stop before the club.' },
  ],
  shortGame: [
    { name: 'Landing spot', how: 'Lay a towel a yard onto the green. Chip 10 balls with one club, landing them on the towel and letting them roll out.' },
    { name: 'Up and down nine', how: 'Drop 9 balls in different spots around a practice green. Play each until it\u2019s holed and count how many you get down in two. Beat that score next time.' },
    { name: 'Least loft', how: 'Hit the same chip with your 8 iron, PW and sand wedge, 5 balls each. On the course, use the least loft that carries the fringe and rolls out.' },
  ],
  approach: [
    { name: 'Middle of the green', how: 'Pick a target green at the range. Hit 10 balls with each of three irons, and count only the shots that would finish on it.' },
    { name: 'Nine-shot ladder', how: 'Hit 3 balls each to targets at 100, 130 and 150 yards, changing club every shot as you would on the course.' },
    { name: 'Pre-shot routine', how: 'For your last 10 balls, stand behind the ball, pick a small target, take one practice swing, then hit. No raking a new ball straight over.' },
  ],
  offTee: [
    { name: 'Fairway gates', how: 'Pick two targets about 30 yards apart at the range. Hit 10 drives and count how many finish between them. Write down the score.' },
    { name: 'Driver or less', how: 'Hit 5 balls each with driver and your 3 wood or hybrid at the same gate. On tight holes, play whichever finished between the targets more often.' },
    { name: 'Alignment stick', how: 'Lay a club or stick on the ground along your target line, and check your feet and shoulders match it before every drive.' },
  ],
  distance: [
    { name: 'Carry check', how: 'On a quiet hole, or at a range with ball tracking, hit 5 balls each with your 9, 7 and 5 iron and note where they land, not where they roll. Use the average, not the best one. Range balls fly 5 to 10% short, so allow for that.' },
    { name: 'On the course: back of the green', how: 'Play every approach to a spot 5 yards past the flag, and take one more club when you\u2019re between. Most of your misses finish short, so the back half is where your good shots end up.' },
  ],
  wedges: [
    { name: 'Clock swings', how: 'With your sand wedge, hit 5 balls each with a hip-high, chest-high and full backswing. Pace off or note the carry of each, and write them down.' },
    { name: 'Gap shots', how: 'Hit 10 balls to a target halfway between your two shortest wedges, choking down an inch on the longer one.' },
  ],
}

const round1 = (n: number) => Math.round(n * 10) / 10
/** Below this a focus is about staying sharp, not saving strokes. */
const MEANINGFUL = 0.3

/**
 * What to practice, most strokes first. It compares you with a typical
 * golfer about 5 shots better (where your next strokes come from), using
 * strokes gained when there's enough, otherwise your fairways, greens,
 * putts and up-and-downs. Rough stroke values: a missed green about 0.65
 * for a 25 handicap (less for better players), a failed up-and-down 1, a
 * three-putt 1, a missed fairway 0.25. Putts a round alone don't say
 * whether the putting or the chipping is at fault: with few greens hit,
 * most putts follow a chip, so the extra is shared between the two.
 */
export function practicePlan(p: PracticeInput, sessionMinutes = 60): PracticePlan {
  const level = p.index !== undefined ? Math.round(p.index) : undefined
  if (level === undefined) {
    return { focus: [], all: [], basis: 'Import your past rounds or finish three rounds here to compare with golfers at your handicap.' }
  }
  const goal = Math.max(0, level - 5)
  const items: Omit<PracticeFocus, 'minutes'>[] = []
  const sg = p.sgPerRound ?? {}
  const typicalSG = typicalAtLevel(goal)
  const goalName = `a typical ${goal} handicap`
  const t = (k: BenchKey) => typicalStat(k, goal)
  const add = (area: PracticeArea, strokes: number, why: string) =>
    items.push({ area, title: AREA_TITLE[area], why, strokes: round1(strokes), drills: DRILLS[area] })
  const missedGreens = 18 * (1 - (p.girPct ?? typicalStat('girPct', level)) / 100)
  const fromSG = (k: SGCategory, what: string) => {
    const lost = typicalSG[k] - sg[k]!
    add(k, lost, lost > 0
      ? `Strokes gained: you lose about ${round1(lost)} a round ${what} compared with ${goalName}.`
      : `Strokes gained: ${what} you\u2019re already as good as ${goalName}.`)
  }

  // Putting and the short game share the extra putts when that's all there is.
  let puttShare = 0
  if (sg.putting !== undefined) {
    fromSG('putting', 'on the greens')
  } else if (p.threePuttPct !== undefined) {
    const lost = ((p.threePuttPct - t('threePuttPct')) / 100) * 18
    add('putting', Math.max(0, lost), lost > 0
      ? `You three-putt ${Math.round(p.threePuttPct)}% of holes; ${goalName} three-putts about ${Math.round(t('threePuttPct'))}%.`
      : `You three-putt only ${Math.round(p.threePuttPct)}% of holes, which is fine. Your extra putts come after chips that finish too far away.`)
  } else if (p.puttsPerRound !== undefined) {
    const extra = p.puttsPerRound - t('puttsPerRound')
    // With 2 or 3 greens hit, most first putts come after a chip.
    puttShare = extra > 0 ? extra / 2 : 0
    add('putting', extra / 2, `You average ${p.puttsPerRound} putts a round; ${goalName} takes about ${t('puttsPerRound').toFixed(1)}. With few greens hit, many of those follow a chip, so putting and chipping share the blame.`)
  }

  if (sg.shortGame !== undefined) {
    fromSG('shortGame', 'around the green')
  } else if (p.upDownPct !== undefined && p.upDownChances >= 10) {
    add('shortGame', ((t('upDownPct') - p.upDownPct) / 100) * missedGreens, `You get up and down ${Math.round(p.upDownPct)}% of the time; ${goalName} manages about ${Math.round(t('upDownPct'))}%.`)
  } else if (puttShare > 0) {
    add('shortGame', puttShare, 'Your extra putts mostly start from chips that finish too far from the hole. Getting chips inside 6 feet saves putts too.')
  }

  // Short misses get their own focus, with the strokes they cost.
  const shortMisses = p.greenShort ?? 0
  const longMisses = p.greenLong ?? 0
  const shortShare = shortMisses + longMisses >= 12 ? shortMisses / (shortMisses + longMisses) : undefined
  const shortCost = shortShare !== undefined && shortShare > 0.55 ? (shortShare - 0.5) * missedGreens * 0.3 : 0

  if (sg.approach !== undefined) {
    fromSG('approach', 'on approach shots')
  } else if (p.girPct !== undefined) {
    add('approach', ((t('girPct') - p.girPct) / 100) * 18 * missedGreenStrokes(level), `You hit ${Math.round(p.girPct)}% of greens; ${goalName} hits about ${Math.round(t('girPct'))}%.${p.greenSide ? ` Misses lean ${p.greenSide}.` : ''}`)
  }
  if (shortCost > 0) {
    add('distance', shortCost, `${Math.round(shortShare! * 100)}% of the greens you missed short or long were short (${shortMisses} short, ${longMisses} long). Most of those are club choice, not swing: take one more club.`)
  }

  if (sg.offTee !== undefined) {
    fromSG('offTee', 'off the tee')
  } else if (p.fairwayPct !== undefined) {
    const pen = p.penaltiesPerRound
    const bothWays = !p.fairwaySide && (p.fairwayMisses ?? 0) >= 20
    add(
      'offTee',
      ((t('fairwayPct') - p.fairwayPct) / 100) * 14 * 0.25 + (pen !== undefined ? Math.max(0, pen - 1) : 0),
      `You hit ${Math.round(p.fairwayPct)}% of fairways; ${goalName} hits about ${Math.round(t('fairwayPct'))}%.${p.fairwaySide ? ` Most misses go ${p.fairwaySide}.` : bothWays ? ' You miss both ways.' : ''}${pen !== undefined && pen >= 1 ? ` You also average ${round1(pen)} penalty strokes a round.` : ''}`,
    )
  }

  const fmt = p.fmt ?? ((y: number) => `${Math.round(y)} yd`)
  const gap = wedgeGap(p.bag, fmt)
  if (gap) items.push({ area: 'wedges', title: AREA_TITLE.wedges, why: gap, drills: DRILLS.wedges })
  const loose = p.clubs.find((c) => c.count >= 8 && c.average > 0 && c.distanceSpread / c.average > 0.12 && clubCode(c.name) !== 'driver')
  if (loose) {
    const appr = items.find((i) => i.area === 'approach')
    if (appr) appr.why += ` Your ${loose.name} varies by about ${fmt(loose.distanceSpread)} shot to shot.`
  }

  // Biggest losses first; a wedge gap or a part already at your goal comes after.
  items.sort((a, b) => (b.strokes ?? 0) - (a.strokes ?? 0))
  const chosen = items.slice(0, 3).map((c) => ((c.strokes ?? 0) > MEANINGFUL ? c : { ...c, strokes: undefined, title: `${c.title}: keep it sharp` }))
  const focus = splitMinutes(chosen, sessionMinutes)

  const basis = Object.keys(sg).length
    ? `Compared with ${goalName}, about 5 shots better than you, using strokes gained from rounds played in the app.`
    : `Compared with ${goalName}, about 5 shots better than you (Shot Scope averages), from your last ${p.rounds} rounds. Stroke values are rough.`
  return { level, goal, focus, all: items, basis }
}

/** Splits the session by strokes, at least 10 minutes each, in 5s that add up to the whole. */
function splitMinutes(chosen: Omit<PracticeFocus, 'minutes'>[], total: number): PracticeFocus[] {
  if (!chosen.length) return []
  const weights = chosen.map((c, i) => Math.max(c.strokes ?? 0, 0.5) + (i === 0 ? 0.5 : 0))
  const sum = weights.reduce((a, b) => a + b, 0)
  const mins = weights.map((w) => Math.max(10, Math.round(((w / sum) * total) / 5) * 5))
  // Make them add up, taking from or giving to the biggest.
  const diff = total - mins.reduce((a, b) => a + b, 0)
  mins[0] = Math.max(10, mins[0] + diff)
  return chosen.map((c, i) => ({ ...c, minutes: mins[i] }))
}

/** A gap of more than 20 yards between wedges, or nothing below the shortest one for half swings. */
function wedgeGap(bag: Club[], fmt: (yards: number) => string): string | undefined {
  const wedges = bag.filter((c) => c.enabled && c.carry > 0 && isWedge(c.name)).sort((a, b) => a.carry - b.carry)
  for (let i = 1; i < wedges.length; i++) {
    const g = wedges[i].carry - wedges[i - 1].carry
    if (g > 20) return `There are ${fmt(g)} between your ${wedges[i - 1].name} (${fmt(wedges[i - 1].carry)}) and ${wedges[i].name} (${fmt(wedges[i].carry)}). Learn a shorter swing to cover the gap.`
  }
  const shortest = wedges[0]
  if (shortest && shortest.carry >= 70) return `Your shortest full wedge goes ${fmt(shortest.carry)}. Shots inside that need a part swing you can trust.`
  return undefined
}
