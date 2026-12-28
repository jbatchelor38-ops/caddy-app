import { debriefRound } from '../domain/debrief'
import { knownHandicap, planRound } from '../domain/gameplan'
import type { GamePlan } from '../domain/gameplan'
import { courseHandicap, roundRating } from '../domain/handicap'
import { favoriteDistance } from '../domain/favorite'
import { clubStats, fairwayCounts, missSide, realLateral, statsForClub } from '../domain/learning'
import { roundHoles } from '../domain/scoring'
import type { Club, Course, Round } from '../domain/types'
import type { AppData } from './data'
import { countedHistory, knownRounds } from './imported'
import { roundLog } from './log'
import { roundSG, tracking } from './tracking'

/** Your index as the app works it out, else the newest full 18-hole one from 18Birdies. */
export function planIndex(d: AppData): number | undefined {
  return tracking(d).handicap.index ?? knownHandicap(d.history)
}

/** Your misses, as the Caddy tab uses them. */
export function planMisses(d: AppData) {
  const stats = clubStats(d.shots, d.bag)
  return {
    prefer: favoriteDistance(d.bag, stats, d.settings.approachYards).yards,
    teeMiss: missSide(fairwayCounts(d.rounds.map((r) => r.scores), countedHistory(d))),
    clubMiss: (c: Club) => realLateral(statsForClub(stats, c)),
  }
}

/** The tees you played here last, else the second set on the card (usually the men's middle tees). */
export function usualTee(d: AppData, course: Course): string {
  const last = d.rounds.filter((r) => r.courseId === course.id).sort((a, b) => b.startedAt - a.startedAt)[0]
  return last?.tee && course.tees.includes(last.tee) ? last.tee : (course.tees[1] ?? course.tees[0] ?? '')
}

/** The nines you played here last: this many of them, or however many that was. */
export function usualNines(d: AppData, course: Course, count?: number): number[] | undefined {
  return d.rounds
    .filter((r) => r.courseId === course.id && r.nineOrder.length > 0 && r.nineOrder.every((n) => course.nines[n]) && (count === undefined || r.nineOrder.length === count))
    .sort((a, b) => b.startedAt - a.startedAt)[0]?.nineOrder
}

/** A hole-by-hole plan for these nines and tees, from everything saved on the phone. */
export function planForCourse(
  d: AppData,
  course: Course,
  order: number[],
  tee: string,
  fmt: (yards: number) => string,
  index: number | undefined = planIndex(d),
  misses: ReturnType<typeof planMisses> = planMisses(d),
): GamePlan {
  const holes = order.flatMap((n) => (course.nines[n]?.holes ?? []).map((hole) => ({ hole, nineName: course.nines[n].name, nineIdx: n })))
  // Your scores on each hole in finished rounds here.
  const past = new Map<string, number[]>()
  for (const r of knownRounds(d)) {
    if (r.courseId !== course.id) continue
    const played = r.nineOrder.flatMap((n) => (course.nines[n]?.holes ?? []).map((h) => `${n}-${h.number}`))
    roundHoles(r, course).forEach((_, i) => {
      const st = r.scores[i]?.strokes
      if (!st || !played[i]) return
      past.set(played[i], [...(past.get(played[i]) ?? []), st])
    })
  }
  const rating = roundRating(course, { nineOrder: order, tee })
  return planRound({
    holes,
    tee,
    bag: d.bag,
    handicap: index,
    courseStrokes: rating && index !== undefined ? courseHandicap(index, rating, order.length === 1 ? 9 : 18) : undefined,
    history: holes.map((x) => past.get(`${x.nineIdx}-${x.hole.number}`) ?? []),
    teeMiss: misses.teeMiss,
    clubMiss: misses.clubMiss,
    prefer: misses.prefer,
    fmt,
  })
}

/** Shots tracked in the app in one round. */
export const roundShots = (d: AppData, id: string) => d.shots.filter((s) => s.source === 'app' && s.roundId === id)

/** The caddy's look back at a finished round, with your handicap and Course Handicap when known. */
export function roundDebrief(d: AppData, round: Round, course: Course | undefined) {
  const holes = roundHoles(round, course)
  const index = planIndex(d)
  const rating = roundRating(course, round)
  const courseStrokes = rating && index !== undefined ? courseHandicap(index, rating, round.nineOrder.length === 1 ? 9 : 18) : undefined
  return { ...debriefRound({ holes, scores: round.scores, sg: roundSG(d, round), courseStrokes, index, shots: roundShots(d, round.id), log: roundLog(d, round.id) }), index }
}
