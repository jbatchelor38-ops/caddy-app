import { courseKey } from '../data/playedCourses'
import type { Course, PastDetails, PastRound, Round } from '../domain/types'
import type { AppData } from './data'
import { nineChoices } from './round'
import type { NineChoice } from './round'

/**
 * Rounds imported from 18Birdies or another file: which ones are the same round as one kept
 * in the app, and the course, nines and tees you add to them. The strokes
 * and totals from the file are never changed, and what nobody entered
 * (putts on a hole, say) stays blank.
 */

/** A round that came as a total, with no holes. */
export const totalOnly = (h: PastRound): boolean => h.source === 'file' && h.strokes > 0 && h.holeStrokes.every((x) => x === null)

/** The score is for the whole round: every hole entered, or a total for it all. */
export const everyHole = (h: PastRound): boolean => totalOnly(h) || h.holeStrokes.every((x) => x)

/** Where an imported round came from, in words. */
export const sourceName = (h: Pick<PastRound, 'source'>) => (h.source === '18birdies' ? '18Birdies' : 'your file')

const dayKey = (t: number) => new Date(t).toDateString()

/** Holes scored in both apps before their scores can settle whether it's one round. */
const MIN_SHARED = 7
/** One round typed into two apps matches nearly everywhere; two rounds by luck match on about a third. */
const SAME_SHARE = 0.7

/** Whether an imported round and an app round on the same day are one round. */
function samePlay(past: PastRound, r: Round): boolean {
  if (past.holeStrokes.length !== r.scores.length) return true // Can't be compared: count the app's own copy only.
  const both = past.holeStrokes.map((h, i) => [h, r.scores[i]?.strokes] as const).filter(([a, b]) => a && b)
  if (both.length < MIN_SHARED) return true
  return both.filter(([a, b]) => a === b).length / both.length >= SAME_SHARE
}

/** Imported rounds also kept in the app, with the app round each one matches. */
export function keptTwice(d: AppData): Map<string, Round> {
  const byDay = new Map<string, Round[]>()
  for (const r of d.rounds) {
    if (!r.finishedAt) continue
    const k = dayKey(r.startedAt)
    byDay.set(k, [...(byDay.get(k) ?? []), r])
  }
  const out = new Map<string, Round>()
  for (const h of d.history) {
    if (h.separate) continue
    const twin = byDay.get(dayKey(h.at))?.find((r) => samePlay(h, r))
    if (twin) out.set(h.id, twin)
  }
  return out
}

/** Imported rounds that count: all but the copies of rounds kept in the app. */
export function countedHistory(d: AppData): PastRound[] {
  const twice = keptTwice(d)
  return twice.size ? d.history.filter((h) => !twice.has(h.id)) : d.history
}

/** Says an imported round is a different one from the app round that day (or takes that back). */
export const setSeparate = (d: AppData, id: string, separate: boolean): AppData => ({
  ...d,
  history: d.history.map((h) => {
    if (h.id !== id) return h
    const { separate: _, ...rest } = h
    return separate ? { ...rest, separate } : rest
  }),
})

/** An imported round as a scorecard, once you've said where it was played. Strokes only. */
export function asRound(d: AppData, past: PastRound): Round | undefined {
  const x = past.details
  const course = x && d.courses.find((c) => c.id === x.courseId)
  if (!x || !course || x.nineOrder.some((n) => !course.nines[n])) return undefined
  return {
    id: past.id,
    courseId: x.courseId,
    courseName: course.name,
    nineOrder: x.nineOrder,
    tee: x.tee,
    startedAt: past.at,
    finishedAt: past.at,
    current: 0,
    scores: past.holeStrokes.map((s) => (s ? { strokes: s } : {})),
    ...(x.card ? { card: x.card } : {}),
  }
}

/** Every finished round whose holes are known: the app's, and imported ones with details. */
export function knownRounds(d: AppData): Round[] {
  return [...d.rounds.filter((r) => r.finishedAt), ...countedHistory(d).flatMap((h) => asRound(d, h) ?? [])]
}

/** Putts for the round: 18Birdies' total, or the one you added. */
export const pastPutts = (h: PastRound): number | undefined => h.putts ?? h.details?.putts

/** The layouts this round could have been: the course's own, with the right number of holes. */
export function layoutsFor(course: Course, past: PastRound): NineChoice[] {
  return nineChoices(course.nines.map((n) => n.name)).filter(
    (c) => c.v.split(',').reduce((n, i) => n + course.nines[Number(i)].holes.length, 0) === past.holeStrokes.length,
  )
}

/** The only sensible layout, when there is one: an 18-hole course from the front, or a nine-hole course. */
export function usualLayout(course: Course, past: PastRound): number[] | undefined {
  const fits = layoutsFor(course, past)
  if (fits.length === 1) return fits[0].v.split(',').map(Number)
  if (course.nines.length === 2 && fits.some((f) => f.v === '0,1')) return [0, 1]
  return undefined
}

/** Par for the round by 18Birdies' own numbers, when every hole was scored. */
export function theirPar(past: PastRound): number | undefined {
  return past.toPar !== undefined && everyHole(past) ? past.strokes - past.toPar : undefined
}

export type DetailsDraft = Partial<Pick<PastDetails, 'courseId' | 'nineOrder' | 'tee' | 'putts'>>

/** What can be filled in before you start: only what's saved, or what couldn't be anything else. */
export function startDetails(d: AppData, past: PastRound): DetailsDraft {
  if (past.details) {
    const { courseId, nineOrder, tee, putts } = past.details
    return { courseId, nineOrder, tee, putts }
  }
  const key = courseKey(past.courseName)
  const course = past.courseName === 'Unknown course' ? undefined : d.courses.find((c) => courseKey(c.name) === key)
  if (!course) return {}
  // The tees you last gave for a round here. Shown for you to check, not saved on its own.
  const last = d.history
    .filter((h) => h.details?.courseId === course.id && course.tees.includes(h.details.tee))
    .sort((a, b) => b.details!.addedAt - a.details!.addedAt)[0]
  return { courseId: course.id, nineOrder: usualLayout(course, past), tee: last?.details?.tee ?? (course.tees.length === 1 ? course.tees[0] : undefined) }
}

/** Saves the details, or takes them off with `undefined`. */
export function setDetails(d: AppData, id: string, draft: DetailsDraft | undefined, now = Date.now()): AppData {
  const course = draft && d.courses.find((c) => c.id === draft.courseId)
  return {
    ...d,
    history: d.history.map((h) => {
      if (h.id !== id) return h
      const { details: was, ...rest } = h
      if (!draft) return rest
      const { courseId, nineOrder, tee, putts } = draft
      if (!course || !courseId || !nineOrder || !tee || !layoutsFor(course, h).some((l) => l.v === nineOrder.join())) return h
      const details: PastDetails = { courseId, nineOrder, tee, addedAt: now }
      if (putts !== undefined && h.putts === undefined) details.putts = putts
      // Still the same nines and tees: keep the card it was played on.
      if (was?.card && was.courseId === courseId && was.nineOrder.join() === nineOrder.join() && was.tee === tee) details.card = was.card
      return { ...rest, details }
    }),
  }
}

/**
 * Other imported rounds at this course with only the tees left to say. A club
 * with three nines has none: which two you played isn't known.
 */
export function sameTeesToo(d: AppData, courseId: string): PastRound[] {
  const course = d.courses.find((c) => c.id === courseId)
  if (!course) return []
  const key = courseKey(course.name)
  return d.history.filter((h) => !h.details && !totalOnly(h) && courseKey(h.courseName) === key && usualLayout(course, h))
}

export function giveTees(d: AppData, courseId: string, tee: string, now = Date.now()): AppData {
  const course = d.courses.find((c) => c.id === courseId)
  if (!course) return d
  return sameTeesToo(d, courseId).reduce((acc, h) => setDetails(acc, h.id, { courseId, nineOrder: usualLayout(course, h), tee }, now), d)
}

/** Puts rounds' details back as they were in `before`. */
export const detailsBack = (before: AppData, ids: string[]) => {
  const old = new Map(before.history.map((h) => [h.id, h.details]))
  return (d: AppData): AppData => ({
    ...d,
    history: d.history.map((h) => {
      if (!ids.includes(h.id)) return h
      const { details: _, ...rest } = h
      const was = old.get(h.id)
      return was ? { ...rest, details: was } : rest
    }),
  })
}

/** Imported rounds still missing their details: the courses you've played most first, newest first in each. */
export function toFillIn(d: AppData): PastRound[] {
  const twice = keptTwice(d)
  const open = d.history.filter((h) => !h.details && !twice.has(h.id) && h.holeStrokes.some((s) => s) && [9, 18].includes(h.holeStrokes.length))
  const count = new Map<string, number>()
  for (const h of open) count.set(courseKey(h.courseName), (count.get(courseKey(h.courseName)) ?? 0) + 1)
  return open.sort((a, b) => {
    const [ka, kb] = [courseKey(a.courseName), courseKey(b.courseName)]
    return count.get(kb)! - count.get(ka)! || ka.localeCompare(kb) || b.at - a.at
  })
}
