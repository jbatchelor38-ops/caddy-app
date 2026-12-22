import { GAMES, starterTarget } from './practiceGames'
import type { GameArea, PracticeGame, PracticeScore } from './practiceGames'
import type { PracticeArea } from './practice'

/**
 * This week's challenge, your practice history, and what your rounds did
 * after you started practicing something. All from saved scores.
 */

export type PracticeLevel = 'easier' | 'harder' | undefined

const DAY = 86_400_000

/** Monday at midnight, on the phone's clock. */
export function weekStart(now: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}

/** Weeks since a fixed Monday, so the challenge moves on by one each week. */
const weekNumber = (start: number) => Math.round((start - Date.UTC(2024, 0, 1)) / (7 * DAY))

export interface Challenge {
  game: PracticeGame
  target: number
  /** The best you've done at it this week. */
  best?: number
  tries: number
  done: boolean
  /** When the week began. */
  start: number
  /** Where the target came from. */
  from: 'level' | 'scores'
}

/** A step up or down: about a tenth of the game's points, at least one. */
const step = (g: PracticeGame, level: PracticeLevel) => (level ? Math.max(1, Math.round(g.max / 10)) * (level === 'harder' ? 1 : -1) : 0)

/**
 * One game for the week, from the parts of your game that cost the most:
 * two weeks out of three on the biggest one, then the next. The target is one
 * better than your usual score before this week, so it holds still all week.
 */
export function weeklyChallenge(p: { focus: PracticeArea[]; scores: PracticeScore[]; handicap?: number; level?: PracticeLevel; now: number }): Challenge {
  const start = weekStart(p.now)
  const week = Math.abs(weekNumber(start))
  const areas: GameArea[] = p.focus.filter((a) => GAMES.some((g) => g.area === a))
  const area = areas.length > 1 && week % 3 === 2 ? areas[1] : (areas[0] ?? 'putting')
  const games = GAMES.filter((g) => g.area === area)
  const game = games[week % games.length]
  const mine = p.scores.filter((s) => s.gameId === game.id).sort((a, b) => b.at - a.at)
  const before = mine.filter((s) => s.at < start).slice(0, 5)
  const usual = before.length ? before.reduce((a, s) => a + s.score, 0) / before.length : undefined
  const base = usual !== undefined ? Math.floor(usual) + 1 : starterTarget(game, p.handicap)
  const target = Math.min(game.max, Math.max(1, base + step(game, p.level)))
  const now = mine.filter((s) => s.at >= start)
  const best = now.length ? Math.max(...now.map((s) => s.score)) : undefined
  return { game, target, best, tries: now.length, done: best !== undefined && best >= target, start, from: usual !== undefined ? 'scores' : 'level' }
}

export interface PracticeHistory {
  /** Days you practiced in the last 4 weeks. */
  recentDays: number
  /** Weeks in a row with some practice, this week or last week included. */
  streak: number
  /** Everything, newest day first. */
  days: { at: number; scores: PracticeScore[] }[]
  /** Games with enough scores to compare your first three with your last three. */
  trends: { game: PracticeGame; first: number; last: number; scores: number }[]
}

const dayStart = (t: number) => new Date(t).setHours(0, 0, 0, 0)
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const tenth = (n: number) => Math.round(n * 10) / 10

export function practiceHistory(scores: PracticeScore[], now: number): PracticeHistory {
  const byDay = new Map<number, PracticeScore[]>()
  for (const s of scores.slice().sort((a, b) => b.at - a.at)) {
    const k = dayStart(s.at)
    byDay.set(k, [...(byDay.get(k) ?? []), s])
  }
  const weeks = new Set([...byDay.keys()].map(weekStart))
  // Noon in the middle of the week before, so a clock change can't skip or repeat one.
  const weekBefore = (w: number) => weekStart(w - 3.5 * DAY)
  let w = weekStart(now)
  if (!weeks.has(w)) w = weekBefore(w)
  let streak = 0
  while (weeks.has(w)) {
    streak++
    w = weekBefore(w)
  }
  const trends = GAMES.flatMap((game) => {
    const mine = scores.filter((s) => s.gameId === game.id).sort((a, b) => a.at - b.at).map((s) => s.score)
    return mine.length >= 6 ? [{ game, first: tenth(mean(mine.slice(0, 3))), last: tenth(mean(mine.slice(-3))), scores: mine.length }] : []
  })
  return {
    recentDays: [...byDay.keys()].filter((d) => d > now - 28 * DAY).length,
    streak,
    days: [...byDay].map(([at, s]) => ({ at, scores: s })),
    trends,
  }
}

export interface AreaRound {
  at: number
  /** Share (0 to 1) or count, over `of` chances. */
  hits: number
  of: number
}

export interface PracticeLink {
  area: PracticeArea
  since: number
  before: { value: number; rounds: number }
  after: { value: number; rounds: number }
}

/** Practice scores in one part of the game before it's worth comparing. */
const MIN_LINK_SCORES = 3
const MIN_LINK_ROUNDS = 3
const LINK_WINDOW = 10

/**
 * Your rounds before and after you started practicing one part of the game.
 * Only a comparison: it never says the practice did it.
 */
export function practiceLinks(scores: PracticeScore[], rounds: Partial<Record<PracticeArea, AreaRound[]>>): PracticeLink[] {
  const out: PracticeLink[] = []
  for (const [area, all] of Object.entries(rounds) as [PracticeArea, AreaRound[]][]) {
    const ids = new Set(GAMES.filter((g) => g.area === area).map((g) => g.id))
    const mine = scores.filter((s) => ids.has(s.gameId)).sort((a, b) => a.at - b.at)
    if (mine.length < MIN_LINK_SCORES) continue
    const since = mine[0].at
    const sorted = all.filter((r) => r.of > 0).sort((a, b) => a.at - b.at)
    const before = sorted.filter((r) => r.at < since).slice(-LINK_WINDOW)
    const after = sorted.filter((r) => r.at >= since).slice(-LINK_WINDOW)
    if (before.length < MIN_LINK_ROUNDS || after.length < MIN_LINK_ROUNDS) continue
    const rate = (rs: AreaRound[]) => rs.reduce((a, r) => a + r.hits, 0) / rs.reduce((a, r) => a + r.of, 0)
    out.push({ area, since, before: { value: rate(before), rounds: before.length }, after: { value: rate(after), rounds: after.length } })
  }
  return out
}
