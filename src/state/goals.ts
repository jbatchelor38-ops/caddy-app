import { goalChoices } from '../domain/goal'
import type { GoalChoice } from '../domain/goal'
import { courseHandicap, roundRating } from '../domain/handicap'
import type { Course, Round } from '../domain/types'
import type { AppData } from './data'
import { planIndex } from './plan'
import { allRounds, full18 } from './stats'

/** The scoring goals to offer for a round: your own best and handicap are worked out, never made up. */
export function goalsFor(d: AppData, course: Course, round: Pick<Round, 'nineOrder' | 'tee'>): GoalChoice[] {
  const holes = round.nineOrder.flatMap((n) => course.nines[n]?.holes ?? [])
  const past = allRounds(d)
  const scores = holes.length > 9 ? full18(past) : past.filter((r) => r.holes === 9 && r.complete && r.strokes > 0)
  const best = scores.length ? Math.min(...scores.map((r) => r.strokes)) : undefined
  const index = course.parsUnchecked ? undefined : planIndex(d)
  const rating = roundRating(course, round)
  const strokes = rating && index !== undefined ? courseHandicap(index, rating, holes.length > 9 ? 18 : 9) : undefined
  const par = holes.reduce((a, h) => a + h.par, 0)
  return goalChoices(holes.length, best, strokes !== undefined ? par + strokes : undefined)
}
