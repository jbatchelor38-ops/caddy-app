import { goalChoices, suggestGoal } from '../domain/goal'
import type { GoalChoice } from '../domain/goal'
import { courseHandicap, roundRating } from '../domain/handicap'
import type { Course, Round } from '../domain/types'
import type { AppData } from './data'
import { planIndex } from './plan'
import { allRounds, full18 } from './stats'

const fullScores = (d: AppData, holes: number): number[] => {
  const past = allRounds(d)
  return (holes > 9 ? full18(past) : past.filter((r) => r.holes === 9 && r.complete && r.strokes > 0)).map((r) => r.strokes)
}

/** A realistic goal for this many holes, from your own rounds. */
export const suggestedGoal = (d: AppData, holes: number) => suggestGoal(fullScores(d, holes))

/** The scoring goals to offer for a round: your own best and handicap are worked out, never made up. */
export function goalsFor(d: AppData, course: Course, round: Pick<Round, 'nineOrder' | 'tee'>): GoalChoice[] {
  const holes = round.nineOrder.flatMap((n) => course.nines[n]?.holes ?? [])
  const scores = fullScores(d, holes.length)
  const best = scores.length ? Math.min(...scores) : undefined
  const index = course.parsUnchecked ? undefined : planIndex(d)
  const rating = roundRating(course, round)
  const strokes = rating && index !== undefined ? courseHandicap(index, rating, holes.length > 9 ? 18 : 9) : undefined
  const par = holes.reduce((a, h) => a + h.par, 0)
  return goalChoices(holes.length, best, strokes !== undefined ? par + strokes : undefined)
}
