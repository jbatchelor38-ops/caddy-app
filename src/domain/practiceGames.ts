import type { PracticeArea } from './practice'

/**
 * Practice games: drills with a score, so practice has something to beat.
 * Each game has a fixed number of balls and a simple rule for a point. The
 * games for your weak spots come first, from the practice plan.
 */

export type GameArea = PracticeArea | 'routine'

export interface PracticeGame {
  id: string
  area: GameArea
  name: string
  /** What to set up. */
  setup: string
  /** How a point is scored. */
  scoring: string
  /** The most points there are. */
  max: number
  /**
   * About what a scratch golfer and a 30 handicap score. The target before
   * you've played is read off a line between them, about 5 shots better than
   * you, so it's a stretch but within reach.
   */
  scratch: number
  high: number
}

export const GAMES: PracticeGame[] = [
  {
    id: 'lag9',
    area: 'putting',
    name: 'Lag 9',
    setup: 'Three balls each from 20, 30 and 40 feet (about 7, 10 and 13 steps).',
    scoring: 'A point for every putt that stops within a putter length of the hole.',
    max: 9,
    scratch: 8,
    high: 3,
  },
  {
    id: 'ladder18',
    area: 'putting',
    name: 'Short putt ladder',
    setup: 'Six balls each from 3, 4 and 5 feet, around the hole like a clock.',
    scoring: 'A point for every putt you make.',
    max: 18,
    scratch: 17,
    high: 10,
  },
  {
    id: 'updown9',
    area: 'shortGame',
    name: 'Up and down 9',
    setup: 'Drop 9 balls in different spots around a practice green: fringe, rough, a bunker, uphill and downhill.',
    scoring: 'Play each until it\u2019s holed. A point for every one down in two.',
    max: 9,
    scratch: 6,
    high: 2,
  },
  {
    id: 'chip10',
    area: 'shortGame',
    name: 'Six-foot circle',
    setup: 'Ten chips from just off the green, changing spot every ball.',
    scoring: 'A point for every chip that finishes within 6 feet (two steps) of the hole.',
    max: 10,
    scratch: 8,
    high: 3,
  },
  {
    id: 'green10',
    area: 'approach',
    name: 'Hit the green',
    setup: 'Pick a range green at about your 7 iron distance. Ten balls, a full routine each.',
    scoring: 'A point for every ball that would finish on the green.',
    max: 10,
    scratch: 7,
    high: 2,
  },
  {
    id: 'ladder9',
    area: 'approach',
    name: 'Nine-shot ladder',
    setup: 'Three targets at about 100, 130 and 150 yards. Change club and target every ball, like on the course.',
    scoring: 'A point for every ball that finishes within about 15 yards of its target.',
    max: 9,
    scratch: 7,
    high: 2,
  },
  {
    id: 'gates10',
    area: 'offTee',
    name: 'Fairway gates',
    setup: 'Pick two targets about 30 yards apart at the range: that\u2019s your fairway. Ten tee shots.',
    scoring: 'A point for every drive that finishes between them.',
    max: 10,
    scratch: 7,
    high: 3,
  },
  {
    id: 'pinhigh10',
    area: 'distance',
    name: 'Pin high',
    setup: 'Ten balls at range flags, changing flag and club every ball.',
    scoring: 'A point for every ball that lands level with the flag or past it. Short doesn\u2019t count.',
    max: 10,
    scratch: 7,
    high: 4,
  },
  {
    id: 'wedge9',
    area: 'wedges',
    name: 'Wedge ladder',
    setup: 'Targets at about 30, 50 and 70 yards. Three balls each, with your part swings.',
    scoring: 'A point for every ball that finishes within 5 yards of its target.',
    max: 9,
    scratch: 6,
    high: 2,
  },
  {
    id: 'routine10',
    area: 'routine',
    name: 'Play the course',
    setup: 'Ten balls, each one a different club and target, with your whole pre-shot routine. No raking the next ball over.',
    scoring: 'A point for every ball you\u2019d be happy with on the course.',
    max: 10,
    scratch: 8,
    high: 3,
  },
]

export const AREA_NAMES: Record<GameArea, string> = {
  putting: 'Putting',
  shortGame: 'Short game',
  approach: 'Approach',
  offTee: 'Tee shots',
  distance: 'Distance',
  wedges: 'Wedges',
  routine: 'Routine',
}

export interface PracticeScore {
  id: string
  gameId: string
  score: number
  /** When it was played (ms). */
  at: number
}

/** Most saved scores kept per game: plenty for a trend. */
export const MAX_SCORES_PER_GAME = 100

/** The target before any score: about what a golfer 5 shots better than you gets. */
export function starterTarget(g: PracticeGame, level: number | undefined): number {
  const goal = Math.max(0, (level ?? 20) - 5)
  const v = g.scratch + ((g.high - g.scratch) * Math.min(goal, 30)) / 30
  return Math.max(1, Math.min(g.max, Math.round(v)))
}

export interface GameRecord {
  /** Scores, newest first. */
  scores: PracticeScore[]
  best?: number
  last?: number
  /** Average of the last five. */
  recent?: number
  /** The score to beat: your best, or the starter target before you've played. */
  toBeat: number
  /** True when toBeat is still the starter target. */
  starter: boolean
}

export function gameRecord(g: PracticeGame, all: PracticeScore[], level: number | undefined): GameRecord {
  const scores = all.filter((s) => s.gameId === g.id).sort((a, b) => b.at - a.at)
  if (!scores.length) return { scores, toBeat: starterTarget(g, level), starter: true }
  const best = Math.max(...scores.map((s) => s.score))
  const five = scores.slice(0, 5)
  const recent = Math.round((five.reduce((a, s) => a + s.score, 0) / five.length) * 10) / 10
  return { scores, best, last: scores[0].score, recent, toBeat: best, starter: false }
}

/** What to say after saving a score. */
export function scoreMessage(g: PracticeGame, score: number, before: GameRecord): string {
  if (score >= g.max) return `Perfect ${score} of ${g.max}. Time to make it harder: move back a step.`
  if (before.starter) {
    return score >= before.toBeat
      ? `${score} of ${g.max}: you beat the target first time. Your best is the one to beat now.`
      : `${score} of ${g.max}. That\u2019s your first score: beat it next time.`
  }
  if (score > before.toBeat) return `New best: ${score} of ${g.max}, up from ${before.toBeat}.`
  if (score === before.toBeat) return `${score} of ${g.max}: you tied your best.`
  if (before.recent !== undefined && score > before.recent) return `${score} of ${g.max}: better than your recent average of ${before.recent}.`
  return `${score} of ${g.max}. Your best is ${before.toBeat}: go again.`
}

/**
 * Games in the order to play them: the areas of your practice plan first
 * (most strokes first), then the routine game, then the rest.
 */
export function gamesFor(focus: PracticeArea[]): { forYou: PracticeGame[]; more: PracticeGame[] } {
  const forYou: PracticeGame[] = []
  for (const a of focus) for (const g of GAMES) if (g.area === a && !forYou.includes(g)) forYou.push(g)
  // With no plan yet, start with the parts most 25 handicaps lose strokes in.
  if (!forYou.length) for (const id of ['lag9', 'updown9', 'green10']) forYou.push(GAMES.find((g) => g.id === id)!)
  const routine = GAMES.find((g) => g.area === 'routine')!
  if (!forYou.includes(routine)) forYou.push(routine)
  return { forYou, more: GAMES.filter((g) => !forYou.includes(g)) }
}
