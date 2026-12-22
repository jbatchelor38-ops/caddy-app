import { NOWHERE, PLAYED_TEES, courseKey, slug, standInNine } from '../data/playedCourses'
import { STAR_HILL_ID } from '../data/starHill'
import type { Course, LngLat, Nine, Round, RoundCard } from '../domain/types'
import { metersBetween } from '../geo/geo'
import type { AppData } from './data'
import { validTeeRating } from './data'
import { withCourse } from './helpers'
import { asRound } from './imported'
import { mappedHoleCount, restoreMaps } from './maps'

/** A place with more than this is several courses: add each one on its own. */
export const MAX_NINES = 6
export const MAX_TEES = 12
/** Two courses with the same name further apart than this are different places. */
const SAME_PLACE_METERS = 8000

// ---- Changing a course's scorecard without changing rounds already played

type Played = Pick<Round, 'nineOrder' | 'tee' | 'card'>

/** The course's card for the nines and tees of a round. */
function cardOf(course: Course, r: Played): RoundCard {
  return {
    holes: r.nineOrder.flatMap((n) => course.nines[n]?.holes ?? []).map((h) => {
      const yards = h.yards && Object.hasOwn(h.yards, r.tee) ? h.yards[r.tee] : undefined
      return { par: h.par, ...(h.handicap !== undefined ? { handicap: h.handicap } : {}), ...(yards !== undefined ? { yards } : {}) }
    }),
    ratings: r.nineOrder.map((n) => {
      const rs = course.nines[n]?.ratings
      const v = rs && Object.hasOwn(rs, r.tee) ? rs[r.tee] : undefined
      return validTeeRating(v) ? v : null
    }),
  }
}

/** Whether anything the old card said is different now. Blanks being filled in don't count. */
function cardChanged(was: RoundCard, now: RoundCard): boolean {
  return (
    was.holes.length !== now.holes.length ||
    was.holes.some((h, i) => {
      const n = now.holes[i]
      return h.par !== n.par || (h.handicap !== undefined && h.handicap !== n.handicap) || (h.yards !== undefined && h.yards !== n.yards)
    }) ||
    Boolean(was.ratings?.some((r, i) => r && (r.rating !== now.ratings?.[i]?.rating || r.slope !== now.ratings?.[i]?.slope)))
  )
}

/**
 * Changes a course. Finished rounds there keep the pars, stroke indexes,
 * yardages and ratings they were played on, so fixing up a card never
 * rewrites old scores to par or the handicap. Stand-in pars aren't worth
 * keeping: rounds follow the real ones once they're filled in.
 */
export function editCourse(d: AppData, id: string, change: (c: Course) => Course, now = Date.now()): AppData {
  const was = d.courses.find((c) => c.id === id)
  if (!was) return d
  const next: Course = { ...change(was), updatedAt: now }
  const keep = <T extends Played & { courseId: string }>(r: T): T => {
    if (was.parsUnchecked || r.card || r.courseId !== id) return r
    const card = cardOf(was, r)
    return cardChanged(card, cardOf(next, r)) ? { ...r, card } : r
  }
  let touched = false
  const rounds = d.rounds.map((r) => {
    if (!r.finishedAt) return r
    let out = keep(r)
    const original = r.original && keep(r.original)
    if (original !== r.original) out = { ...out, original }
    if (out !== r) touched = true
    return out
  })
  const history = d.history.map((h) => {
    const details = h.details && keep(h.details)
    if (details === h.details) return h
    touched = true
    return { ...h, details }
  })
  return withCourse(touched ? { ...d, rounds, history } : d, next)
}

/** Finished rounds here that keep an older scorecard. */
export function roundsOnOldCard(d: AppData, id: string): Round[] {
  const c = d.courses.find((x) => x.id === id)
  const old = (r: Played & { courseId: string }) => r.courseId === id && r.card && cardChanged(r.card, cardOf(c!, r))
  return c ? [...d.rounds.filter((r) => r.finishedAt && old(r)), ...d.history.filter((h) => h.details && old(h.details)).flatMap((h) => asRound(d, h) ?? [])] : []
}

/** The old card was simply wrong: score past rounds on today's. */
export function applyCardToPastRounds(d: AppData, id: string): AppData {
  return {
    ...d,
    rounds: d.rounds.map((r) => {
      if (r.courseId !== id || !r.card) return r
      const { card: _, ...rest } = r
      return rest
    }),
    history: d.history.map((h) => {
      if (h.details?.courseId !== id || !h.details.card) return h
      const { card: _, ...details } = h.details
      return { ...h, details }
    }),
  }
}

/** Puts one course and the rounds on it back as they were in `before`, leaving everything else. */
export function putCourseBack(before: AppData, id: string): (d: AppData) => AppData {
  const course = before.courses.find((c) => c.id === id)
  const old = new Map(before.rounds.map((r) => [r.id, r]))
  return (d) => {
    if (!course) return d
    const courses = d.courses.some((c) => c.id === id) ? d.courses.map((c) => (c.id === id ? course : c)) : [...d.courses, course]
    const rounds = d.rounds.map((r) => {
      const was = old.get(r.id)
      if (!was || r.courseId !== id) return r
      // Only what a course change touches: scores entered since stay.
      const { card: _, original, ...rest } = r
      const out: Round = { ...rest, tee: was.tee }
      if (was.card) out.card = was.card
      if (original) out.original = was.original ?? original
      return out
    })
    const past = new Map(before.history.map((h) => [h.id, h.details]))
    const history = d.history.map((h) => {
      const was = past.get(h.id)
      if (!h.details || h.details.courseId !== id || was?.courseId !== id) return h
      const { card: _, ...rest } = h.details
      return { ...h, details: { ...rest, tee: was.tee, ...(was.card ? { card: was.card } : {}) } }
    })
    return { ...d, courses, rounds, history }
  }
}

// ---- Tees and nines

/** A tee name that can be used: not blank, not taken, not absurdly long. */
export function teeNameProblem(course: Course, name: string, current?: string): string | undefined {
  const n = name.trim()
  if (!n) return 'Tees need a name.'
  if (n.length > 40) return 'That name is too long.'
  if (['__proto__', 'constructor', 'prototype'].includes(n)) return "That name can't be used."
  if (course.tees.some((t) => t !== current && t.toLowerCase() === n.toLowerCase())) return `There are already ${n} tees.`
  return undefined
}

const moveKey = <T,>(rec: Record<string, T> | undefined, from: string, to: string | undefined): Record<string, T> | undefined => {
  if (!rec || !Object.hasOwn(rec, from)) return rec
  const { [from]: v, ...rest } = rec
  return to === undefined ? rest : { ...rest, [to]: v }
}

const withTeeKey = (c: Course, from: string, to: string | undefined): Course => ({
  ...c,
  nines: c.nines.map((n) => {
    const nine: Nine = { ...n, holes: n.holes.map((h) => (h.yards ? { ...h, yards: moveKey(h.yards, from, to) } : h)) }
    if (n.ratings) nine.ratings = moveKey(n.ratings, from, to)
    return nine
  }),
})

export const addTee = (c: Course, name: string): Course => (teeNameProblem(c, name) || c.tees.length >= MAX_TEES ? c : { ...c, tees: [...c.tees, name.trim()] })

/** Renames tees everywhere they're used, rounds included: they're the same tees. */
export function renameTee(d: AppData, id: string, from: string, name: string, now = Date.now()): AppData {
  const c = d.courses.find((x) => x.id === id)
  const to = name.trim()
  if (!c || from === to || !c.tees.includes(from) || teeNameProblem(c, to, from)) return d
  const next: Course = { ...withTeeKey(c, from, to), tees: c.tees.map((t) => (t === from ? to : t)), updatedAt: now }
  const move = <T extends { courseId: string; tee: string }>(r: T): T => (r.courseId === id && r.tee === from ? { ...r, tee: to } : r)
  return withCourse({ ...d, rounds: d.rounds.map((r) => { const m = move(r); return m.original ? { ...m, original: move(m.original) } : m }), history: d.history.map((h) => (h.details ? { ...h, details: move(h.details) } : h)) }, next)
}

export const removeTee = (c: Course, tee: string): Course => (c.tees.length < 2 ? c : { ...withTeeKey(c, tee, undefined), tees: c.tees.filter((t) => t !== tee) })

/**
 * One more nine at the end, so the nines rounds already point to don't move.
 * Its pars are stand-ins, so past rounds first get the card they were played on.
 */
export function addNine(d: AppData, id: string, now = Date.now()): AppData {
  const c = d.courses.find((x) => x.id === id)
  if (!c || c.nines.length >= MAX_NINES) return d
  const names = new Set(c.nines.map((n) => n.name.trim().toLowerCase()))
  let k = c.nines.length + 1
  while (names.has(`nine ${k}`)) k++
  const rounds = c.parsUnchecked ? d.rounds : d.rounds.map((r) => (r.finishedAt && r.courseId === id && !r.card ? { ...r, card: cardOf(c, r) } : r))
  const history = c.parsUnchecked ? d.history : d.history.map((h) => (h.details?.courseId === id && !h.details.card ? { ...h, details: { ...h.details, card: cardOf(c, h.details) } } : h))
  return withCourse({ ...d, rounds, history }, { ...c, nines: [...c.nines, standInNine(`Nine ${k}`, 4)], parsUnchecked: true, updatedAt: now })
}

/** Only the last nine can go, and only when no round was played on it. */
export function canRemoveNine(d: AppData, c: Course): boolean {
  const last = c.nines.length - 1
  const on = (r: { courseId: string; nineOrder: number[] }) => r.courseId === c.id && r.nineOrder.includes(last)
  // Star Hill's third nine comes back by itself, so don't offer it.
  return last > 0 && c.id !== STAR_HILL_ID && !d.rounds.some((r) => on(r) || (r.original && on(r.original))) && !d.history.some((h) => h.details && on(h.details))
}

export const removeLastNine = (c: Course): Course => ({ ...c, nines: c.nines.slice(0, -1) })

// ---- Adding, finding and removing courses

const NINE_NAMES: Record<number, string[]> = { 1: ['Nine'], 2: ['Front', 'Back'] }

/** A course to fill in: stand-in pars, clearly marked, until OpenStreetMap or you give the real ones. */
export function newCourse(courses: Course[], input: { name: string; nines: number; center?: LngLat }, now = Date.now()): Course {
  const name = input.name.replace(/\s+/g, ' ').trim().slice(0, 80) || 'New Course'
  const count = Math.min(MAX_NINES, Math.max(1, Math.round(input.nines)))
  const ids = new Set(courses.map((c) => c.id))
  const base = `course-${slug(name)}`
  let id = base
  for (let n = 2; ids.has(id); n++) id = `${base}-${n}`
  const names = NINE_NAMES[count] ?? Array.from({ length: count }, (_, i) => `Nine ${i + 1}`)
  const course: Course = {
    id,
    name,
    center: input.center ?? NOWHERE,
    tees: [...PLAYED_TEES],
    nines: names.map((n) => standInNine(n, 4)),
    updatedAt: now,
    source: 'added',
    parsUnchecked: true,
  }
  if (!input.center) course.unplaced = true
  return course
}

/** The course in your list this is, by name and place, so one doesn't end up in it twice. */
export function sameCourse(courses: Course[], name: string, center?: LngLat): Course | undefined {
  const key = courseKey(name)
  if (!key) return undefined
  return courses.find((c) => courseKey(c.name) === key && (!center || (!c.unplaced && metersBetween(c.center, center) < SAME_PLACE_METERS)))
}

/** The course of yours at this spot, for one the map has no name for. */
export function courseHere(courses: Course[], center: LngLat): Course | undefined {
  return courses.find((c) => !c.unplaced && metersBetween(c.center, center) < 600)
}

/**
 * Which of your unplaced courses an unnamed one might be: by the words you
 * searched for, or by a town in its address that the name is made of. Only
 * something to ask about.
 */
export function guessCourse(courses: Course[], where: string, searched = ''): Course | undefined {
  const byWords = searched ? maybeCourse(courses, searched) : undefined
  if (byWords) return byWords
  const towns = new Set(where.split(',').map(courseKey).filter(Boolean))
  const fits = courses.filter((c) => c.unplaced && towns.has(courseKey(c.name)))
  return fits.length === 1 ? fits[0] : undefined
}

/**
 * A course of yours that goes by this name but isn't on the map yet. A name
 * alone doesn't make it this one (there can be same-named golf clubs on three
 * continents), so this is only something to ask about.
 */
export function maybeCourse(courses: Course[], name: string): Course | undefined {
  const key = courseKey(name)
  return key ? courses.find((c) => c.unplaced && courseKey(c.name) === key) : undefined
}

/** Puts a course on the map. */
export function placeCourse(c: Course, center: LngLat): Course {
  const { unplaced: _, ...rest } = c
  return { ...rest, center }
}

/** Only courses you added, with no rounds on them: rounds need their course for pars. */
export function canDeleteCourse(d: AppData, c: Course): boolean {
  return c.source === 'added' && !d.rounds.some((r) => r.courseId === c.id || r.original?.courseId === c.id) && !d.history.some((h) => h.details?.courseId === c.id)
}

export function deleteCourse(d: AppData, id: string): AppData {
  const c = d.courses.find((x) => x.id === id)
  return c && canDeleteCourse(d, c) ? { ...d, courses: d.courses.filter((x) => x.id !== id) } : d
}

/**
 * Adds courses from a file. Holes you've mapped and scorecards you've
 * filled in are never touched: a course you have only gains what's missing.
 */
export function mergeCourses(courses: Course[], saved: Course[]): { courses: Course[]; restored: number } {
  let out = courses
  // The same course can have another id on someone else's phone.
  const from = saved
    .filter((s) => mappedHoleCount(s) > 0)
    .map((s) => {
      if (courses.some((c) => c.id === s.id)) return s
      const full = s.name.trim().toLowerCase()
      // A file someone chose to add: an unplaced course has to have the very same name.
      const mine = sameCourse(courses, s.name, s.unplaced ? undefined : s.center) ?? courses.find((c) => c.unplaced && c.name.trim().toLowerCase() === full)
      return mine ? { ...s, id: mine.id } : ({ ...s, source: 'added' } as Course)
    })
  for (const s of from) {
    out = out.map((c) => {
      if (c.id !== s.id) return c
      let next = c
      if (c.unplaced && !s.unplaced) next = placeCourse(next, s.center)
      // Nothing of yours on it yet but stand-ins: take the file's card too.
      if (c.parsUnchecked && mappedHoleCount(c) === 0 && s.nines.length >= c.nines.length) {
        const { parsUnchecked: _, ...rest } = next
        const blank = s.nines.map((n) => ({ ...n, holes: n.holes.map(({ tee: _t, fairway: _f, hazards: _h, fromOsm: _o, ...h }) => ({ ...h, green: {} })) }))
        next = { ...rest, nines: blank, tees: s.tees.length ? s.tees : c.tees, ...(s.parsUnchecked ? { parsUnchecked: true } : {}) }
      }
      return next
    })
  }
  return restoreMaps(out, from)
}

// ---- Listing courses

/** When each course was last played, from rounds here and imported ones. */
export function lastPlayed(d: AppData): Map<string, number> {
  const byKey = new Map<string, number>()
  for (const h of d.history) {
    // Where you say it was beats the name in the file.
    const k = courseKey(d.courses.find((c) => c.id === h.details?.courseId)?.name ?? h.courseName)
    if (k) byKey.set(k, Math.max(byKey.get(k) ?? 0, h.at))
  }
  const out = new Map<string, number>()
  for (const c of d.courses) {
    const at = byKey.get(courseKey(c.name))
    if (at) out.set(c.id, at)
  }
  for (const r of d.rounds) out.set(r.courseId, Math.max(out.get(r.courseId) ?? 0, r.startedAt))
  return out
}

const RECENT = 3

/** The course list in the order you'd look for one. Each course is in one part only. */
export function courseSections(d: AppData): { favorites: Course[]; recent: Course[]; others: Course[]; before: Course[] } {
  const when = lastPlayed(d)
  const favorites = d.courses.filter((c) => c.favorite)
  const recent = d.courses
    .filter((c) => !c.favorite && when.has(c.id))
    .sort((a, b) => when.get(b.id)! - when.get(a.id)!)
    .slice(0, RECENT)
  const rest = d.courses.filter((c) => !c.favorite && !recent.includes(c))
  // Courses from 18Birdies you haven't started mapping go in their own list.
  const isBefore = (c: Course) => c.source === '18birdies' && mappedHoleCount(c) === 0
  return { favorites, recent, others: rest.filter((c) => !isBefore(c)), before: rest.filter(isBefore) }
}

/** The course to start a round on: where you last played here, else a favorite. */
export function usualCourse(d: AppData): Course | undefined {
  const last = d.rounds.reduce<Round | undefined>((a, r) => (d.courses.some((c) => c.id === r.courseId) && (!a || r.startedAt > a.startedAt) ? r : a), undefined)
  return d.courses.find((c) => c.id === last?.courseId) ?? d.courses.find((c) => c.favorite) ?? d.courses[0]
}

/** Whether a round's score against par can be trusted. */
export const parsAreReal = (r: Round, c: Course | undefined): boolean => Boolean(r.card || !c?.parsUnchecked)
