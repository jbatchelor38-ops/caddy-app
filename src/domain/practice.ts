import { clubCode, isWedge } from './learning'
import type { ClubStats, Depth, Side } from './learning'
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

export function typicalStat(key: BenchKey, index: number): number {
  const [a, b, c] = BENCH[key]
  const h = Math.max(0, index)
  if (h <= 10) return a + ((b - a) * h) / 10
  if (h <= 20) return b + ((c - b) * (h - 10)) / 10
  return c + (((c - b) / 10) * (h - 20)) / 2
}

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
  /** Rough strokes a round it costs you against golfers at your level. */
  strokes?: number
  minutes: number
  drills: Drill[]
}

export interface PracticePlan {
  /** The handicap compared against. */
  level?: number
  focus: PracticeFocus[]
  /** What the plan is built from, for a footnote. */
  basis: string
}

export interface PracticeInput {
  index?: number
  /** Rounds behind the round stats. */
  rounds: number
  fairwayPct?: number
  fairwaySide?: Side
  girPct?: number
  greenDepth?: Depth
  greenSide?: Side
  puttsPerRound?: number
  /** Share of holes with three putts or more (rounds played in the app). */
  threePuttPct?: number
  upDownPct?: number
  upDownChances: number
  /** Strokes gained against your level, when there's enough to show it. */
  sgVsLevel?: Partial<Record<SGCategory, number>>
  bag: Club[]
  clubs: ClubStats[]
}

const AREA_TITLE: Record<PracticeArea, string> = {
  putting: 'Putting',
  shortGame: 'Chipping and pitching',
  approach: 'Approach shots',
  offTee: 'Tee shots',
  distance: 'Carry the ball far enough',
  wedges: 'Wedge distances',
}

const DRILLS: Record<PracticeArea, Drill[]> = {
  putting: [
    { name: 'Lag ladder', how: 'Putt 3 balls each from 20, 30 and 40 feet. Try to stop every one within a club length past the hole. Start again if one finishes short.' },
    { name: 'Circle of six', how: 'Put 6 balls in a circle 3 feet from the hole. Make all 6, then move out to 4 feet.' },
    { name: 'Speed gate', how: 'Lay a club 18 inches behind the hole. From 10 feet, every putt must reach the hole and stop before the club.' },
  ],
  shortGame: [
    { name: 'Landing spot', how: 'Lay a towel on the green 3 paces on. Chip 10 balls with one club, landing them on the towel and letting them roll out.' },
    { name: 'Up and down nine', how: 'Drop 9 balls in different spots around a practice green. Play each until it\u2019s holed and count how many you get down in two. Beat that score next time.' },
    { name: 'One club, three shots', how: 'With your pitching wedge, hit a low runner, a normal chip and a high pitch to the same hole, 5 balls each.' },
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
    { name: 'Carry check', how: 'At the range, hit 5 balls each with your 9, 7 and 5 iron and note where they land, not where they roll. Compare with your bag numbers.' },
    { name: 'Back of the green', how: 'Play every approach to a target 5 yards past the flag. Most of your misses finish short, so the back half of the green is where your good shots end up.' },
  ],
  wedges: [
    { name: 'Clock swings', how: 'With your sand wedge, hit 5 balls each with a hip-high, chest-high and full backswing. Pace off or note the carry of each, and write them down.' },
    { name: 'Gap shots', how: 'Hit 10 balls to a target halfway between your two shortest wedges, choking down an inch on the longer one.' },
  ],
}

const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * What to practice, most strokes first. Uses strokes gained against your
 * level when there's enough, otherwise compares your fairways, greens,
 * putts and up-and-downs with a typical golfer at your handicap. The stroke
 * values are rough: a missed green costs about 0.4 strokes, a missed
 * fairway about 0.25, a missed up-and-down about 0.8.
 */
export function practicePlan(p: PracticeInput, sessionMinutes = 60): PracticePlan {
  const level = p.index !== undefined ? Math.round(p.index) : undefined
  const items: Omit<PracticeFocus, 'minutes'>[] = []
  const vs = p.sgVsLevel ?? {}
  const sgName = level !== undefined ? `a typical ${level} handicap` : 'a typical golfer'
  const add = (area: PracticeArea, strokes: number | undefined, why: string) =>
    items.push({ area, title: AREA_TITLE[area], why, strokes: strokes !== undefined ? round1(strokes) : undefined, drills: DRILLS[area] })

  if (level !== undefined) {
    // Putting
    if (vs.putting !== undefined) {
      add('putting', -vs.putting, `Strokes gained says you lose ${Math.abs(vs.putting).toFixed(1)} a round on the greens to ${sgName}.`)
    } else if (p.puttsPerRound !== undefined) {
      const t = typicalStat('puttsPerRound', level)
      const lost = p.puttsPerRound - t
      add('putting', lost, `You average ${p.puttsPerRound} putts a round; ${sgName} takes about ${t.toFixed(1)}.${p.threePuttPct !== undefined && p.threePuttPct > typicalStat('threePuttPct', level) ? ` You three-putt ${Math.round(p.threePuttPct)}% of holes.` : ''}`)
    }
    // Short game
    if (vs.shortGame !== undefined) {
      add('shortGame', -vs.shortGame, `Strokes gained says you lose ${Math.abs(vs.shortGame).toFixed(1)} a round around the green to ${sgName}.`)
    } else if (p.upDownPct !== undefined && p.upDownChances >= 10) {
      const t = typicalStat('upDownPct', level)
      const missedGreens = 18 * (1 - (p.girPct ?? typicalStat('girPct', level)) / 100)
      add('shortGame', ((t - p.upDownPct) / 100) * missedGreens * 0.8, `You get up and down ${Math.round(p.upDownPct)}% of the time; ${sgName} manages about ${Math.round(t)}%.`)
    }
    // Approach
    if (vs.approach !== undefined) {
      add('approach', -vs.approach, `Strokes gained says you lose ${Math.abs(vs.approach).toFixed(1)} a round on approach shots to ${sgName}.`)
    } else if (p.girPct !== undefined) {
      const t = typicalStat('girPct', level)
      add('approach', ((t - p.girPct) / 100) * 18 * 0.4, `You hit ${Math.round(p.girPct)}% of greens; ${sgName} hits about ${Math.round(t)}%.${p.greenSide ? ` Misses lean ${p.greenSide}.` : ''}`)
    }
    // Off the tee
    if (vs.offTee !== undefined) {
      add('offTee', -vs.offTee, `Strokes gained says you lose ${Math.abs(vs.offTee).toFixed(1)} a round off the tee to ${sgName}.`)
    } else if (p.fairwayPct !== undefined) {
      const t = typicalStat('fairwayPct', level)
      add('offTee', ((t - p.fairwayPct) / 100) * 14 * 0.25, `You hit ${Math.round(p.fairwayPct)}% of fairways; ${sgName} hits about ${Math.round(t)}%.${p.fairwaySide ? ` Most misses go ${p.fairwaySide}.` : ' You miss both ways.'}`)
    }
  }

  // Better than your level everywhere: still practice the weakest part.
  items.sort((a, b) => (b.strokes ?? -99) - (a.strokes ?? -99))

  const extra: Omit<PracticeFocus, 'minutes'>[] = []
  if (p.greenDepth === 'short') {
    extra.push({ area: 'distance', title: AREA_TITLE.distance, why: 'Most of your missed greens come up short. Knowing your real carry fixes more of those than a better swing.', drills: DRILLS.distance })
  }
  const gap = wedgeGap(p.bag)
  if (gap) extra.push({ area: 'wedges', title: AREA_TITLE.wedges, why: gap, drills: DRILLS.wedges })
  const loose = p.clubs.find((c) => c.count >= 8 && c.average > 0 && c.distanceSpread / c.average > 0.12 && clubCode(c.name) !== 'driver')
  if (loose) {
    const extraWhy = ` Your ${loose.name} varies by about ${Math.round(loose.distanceSpread)} yd shot to shot.`
    const appr = items.find((i) => i.area === 'approach')
    if (appr) appr.why += extraWhy
  }

  // Up to three: the biggest stroke losses, then the extras.
  const chosen = [...items.filter((i) => (i.strokes ?? 0) > 0.3), ...extra, ...items.filter((i) => !((i.strokes ?? 0) > 0.3))].slice(0, 3)
  const weights = chosen.map((c, i) => Math.max(c.strokes ?? 0, 0.5) + (i === 0 ? 0.5 : 0))
  const total = weights.reduce((a, b) => a + b, 0)
  const focus = chosen.map((c, i) => ({ ...c, minutes: Math.max(10, Math.round(((weights[i] / total) * sessionMinutes) / 5) * 5) }))

  const basis =
    level === undefined
      ? 'Import your 18Birdies rounds or finish three rounds here to compare with golfers at your handicap.'
      : Object.keys(vs).length
        ? `Compared with a typical ${level} handicap, using strokes gained from rounds played in the app.`
        : `Compared with a typical ${level} handicap (Shot Scope averages), from your last ${p.rounds} rounds. Stroke values are rough.`
  return { level, focus, basis }
}

/** A gap of more than 20 yards between wedges, or nothing below the shortest one for half swings. */
function wedgeGap(bag: Club[]): string | undefined {
  const wedges = bag.filter((c) => c.enabled && c.carry > 0 && isWedge(c.name)).sort((a, b) => a.carry - b.carry)
  for (let i = 1; i < wedges.length; i++) {
    const g = wedges[i].carry - wedges[i - 1].carry
    if (g > 20) return `There are ${g} yards between your ${wedges[i - 1].name} (${wedges[i - 1].carry}) and ${wedges[i].name} (${wedges[i].carry}). Learn a shorter swing to cover the gap.`
  }
  const shortest = wedges[0]
  if (shortest && shortest.carry >= 70) return `Your shortest full wedge goes ${shortest.carry}. Shots inside that need a part swing you can trust.`
  return undefined
}
