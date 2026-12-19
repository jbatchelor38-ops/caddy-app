import { clubStats, fairwayCounts, greenCounts, missDepth, missSide, scoring } from '../domain/learning'
import type { ClubStats, Depth, ScoringSummary, Side } from '../domain/learning'
import { practicePlan } from '../domain/practice'
import type { PracticeInput, PracticePlan } from '../domain/practice'
import type { SGSummary } from '../domain/strokesGained'
import type { Club, MissCounts } from '../domain/types'
import type { AppData } from './data'
import { planIndex } from './plan'
import { tracking } from './tracking'
import type { ShortGame } from './tracking'

/** Rounds the "how you play now" numbers come from: recent enough to be you today. */
export const RECENT_ROUNDS = 20

/**
 * Everything the caddy knows about your game, as plain numbers. The
 * practice plan and "Ask your caddy" read it, and it's shaped so a chat
 * model could be handed it as context later.
 */
export interface CaddyContext {
  index?: number
  scoring: ScoringSummary
  /** Rounds behind the fairway, green and putting numbers. */
  recentRounds: number
  fairways: MissCounts & { pct?: number; side?: Side }
  greens: MissCounts & { pct?: number; side?: Side; depth?: Depth }
  puttsPerRound?: number
  /** Penalty strokes a round, from recent app rounds with penalties entered. */
  penaltiesPerRound?: number
  short: ShortGame
  sg: SGSummary
  bag: Club[]
  clubs: ClubStats[]
}

const pct = (m: MissCounts) => (m.tracked >= 18 ? (m.hit / m.tracked) * 100 : undefined)

export function caddyContext(d: AppData): CaddyContext {
  const recentHistory = d.history.slice().sort((a, b) => b.at - a.at).slice(0, RECENT_ROUNDS)
  const recentApp = d.rounds.filter((r) => r.finishedAt).sort((a, b) => b.startedAt - a.startedAt).slice(0, RECENT_ROUNDS)
  const fw = fairwayCounts(recentApp.map((r) => r.scores), recentHistory)
  const gr = greenCounts(recentHistory)
  const t = tracking(d)
  const full = [
    ...recentApp.filter((r) => r.scores.length === 18).map((r) => ({
      at: r.startedAt,
      strokes: r.scores.reduce((a, s) => a + (s.strokes ?? 0), 0),
      complete: r.scores.every((s) => s.strokes),
      putts: r.scores.every((s) => s.putts !== undefined) ? r.scores.reduce((a, s) => a + (s.putts ?? 0), 0) : undefined,
    })),
    ...d.history.filter((h) => h.holeStrokes.length === 18).map((h) => ({ at: h.at, strokes: h.strokes, complete: h.holeStrokes.every((x) => x !== null), putts: h.putts })),
  ]
  return {
    index: planIndex(d),
    scoring: scoring(full),
    recentRounds: Math.max(recentHistory.length, recentApp.length),
    fairways: { ...fw, pct: pct(fw), side: missSide(fw) },
    greens: { ...gr, pct: pct(gr), side: missSide(gr), depth: missDepth(gr) },
    puttsPerRound: scoring(full).puttsPerRound,
    penaltiesPerRound: penalties(recentApp),
    short: t.short,
    sg: t.sg,
    bag: d.bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => b.carry - a.carry),
    clubs: clubStats(d.shots, d.bag),
  }
}

/** Penalties a round, only from full rounds where some were entered (an empty box isn't a zero). */
function penalties(rounds: { scores: { penalties?: number }[] }[]): number | undefined {
  const with18 = rounds.filter((r) => r.scores.length === 18 && r.scores.some((s) => s.penalties !== undefined))
  if (with18.length < 3) return undefined
  return with18.reduce((a, r) => a + r.scores.reduce((b, s) => b + (s.penalties ?? 0), 0), 0) / with18.length
}

export function practiceInput(c: CaddyContext): PracticeInput {
  return {
    index: c.index,
    rounds: c.recentRounds,
    fairwayPct: c.fairways.pct,
    fairwaySide: c.fairways.side,
    girPct: c.greens.pct,
    greenDepth: c.greens.depth,
    greenSide: c.greens.side,
    puttsPerRound: c.puttsPerRound,
    threePuttPct: c.short.puttHoles >= 18 ? (c.short.threePutts / c.short.puttHoles) * 100 : undefined,
    upDownPct: c.short.upDownChances >= 10 ? (c.short.upDowns / c.short.upDownChances) * 100 : undefined,
    upDownChances: c.short.upDownChances,
    sgPerRound: c.sg.perRound,
    fairwayMisses: c.fairways.left + c.fairways.right,
    greenShort: c.greens.short,
    greenLong: c.greens.long,
    penaltiesPerRound: c.penaltiesPerRound,
    bag: c.bag,
    clubs: c.clubs,
  }
}

export function practiceFor(d: AppData): PracticePlan {
  return practicePlan(practiceInput(caddyContext(d)))
}
