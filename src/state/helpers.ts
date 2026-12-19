import type { Course, Round } from '../domain/types'
import type { AppData } from './data'

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/** Replaces one course by id. */
export function withCourse(d: AppData, course: Course): AppData {
  return { ...d, courses: d.courses.map((c) => (c.id === course.id ? course : c)) }
}

export function withRound(d: AppData, round: Round): AppData {
  return { ...d, rounds: d.rounds.map((r) => (r.id === round.id ? round : r)) }
}
