import type { Course, Hole, LngLat, Nine, PastRound, Shot } from '../domain/types'

/**
 * Makes a course for every course in your imported 18Birdies rounds, so the
 * course list holds every course you've played. Only the name comes from
 * 18Birdies. Where it is comes from your own tracked shots there, or from
 * OpenStreetMap when you look it up. Pars start as stand-ins until
 * OpenStreetMap or you fill them in. Everything stays on the phone.
 */

/** Tees offered on a course you haven't set up yet. */
export const PLAYED_TEES = ['Blue', 'White', 'Gold', 'Red']
/** Stand-in spot for a course that hasn't been found on the map yet. */
export const NOWHERE: LngLat = [0, 0]
/** More than anyone plays; a history that names more is damaged. */
const MAX_PLAYED_COURSES = 300
const MIN_SHOTS_FOR_SPOT = 3

// "(CLOSED Name" or "CLOSED Name", but not a course really called "Closed Creek".
const CLOSED = /^(?:\(\s*[Cc][Ll][Oo][Ss][Ee][Dd]\b\)?|CLOSED\b)[\s:-]*/

/** Tidies a name from the file: spaces, and a "(CLOSED" tag some courses carry. */
export function cleanCourseName(raw: string): { name: string; closed: boolean } {
  const trimmed = raw.replace(/\s+/g, ' ').trim()
  const closed = CLOSED.test(trimmed)
  const name = (closed ? trimmed.replace(CLOSED, '') : trimmed).replace(/^[()\s]+|[(\s]+$/g, '').trim().slice(0, 80)
  return { name: name || trimmed.slice(0, 80), closed }
}

const FILLER = new Set(['the', 'golf', 'club', 'course', 'country', 'and', 'cc', 'gc', 'links', 'resort', 'at', 'of'])

/** A loose key for "is this the same course": "Star Hill Golf Club" and "Star Hill GC" match. */
export function courseKey(name: string): string {
  const words = cleanCourseName(name)
    .name.toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(' ')
    .filter(Boolean)
  const kept = words.filter((w) => !FILLER.has(w))
  return (kept.length ? kept : words).join('')
}

export const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'course'

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** The middle of your own tracked shots there, if there are enough. */
function spotFromShots(roundIds: Set<string>, shots: Shot[]): LngLat | undefined {
  const pts = shots.filter((s) => s.roundId && roundIds.has(s.roundId)).map((s) => s.from)
  if (pts.length < MIN_SHOTS_FOR_SPOT) return undefined
  return [median(pts.map((p) => p[0])), median(pts.map((p) => p[1]))]
}

const mostCommon = (xs: number[]) => {
  const counts = new Map<number, number>()
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]
}

/** Par for the whole course, from rounds with every hole entered: strokes minus strokes over par. */
function parFrom(rounds: PastRound[], holes: 9 | 18): number | undefined {
  const pars = rounds
    .filter((r) => r.holeStrokes.length === holes && r.toPar !== undefined && r.holeStrokes.every((h) => h !== null))
    .map((r) => r.strokes - (r.toPar as number))
    .filter((p) => p >= holes * 3 && p <= holes * 5)
  return mostCommon(pars)
}

export function standInNine(name: string, par: number): Nine {
  const holes: Hole[] = Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par, green: {} }))
  return { name, holes }
}

interface Played {
  name: string
  closed: boolean
  rounds: PastRound[]
}

/** Courses in your history, most played first. Names that are only "Unknown course" are left out. */
export function playedCourseNames(history: PastRound[]): Played[] {
  const byKey = new Map<string, Played>()
  for (const r of history) {
    if (r.source !== '18birdies' || !r.courseName || r.courseName === 'Unknown course') continue
    const key = courseKey(r.courseName)
    if (!key) continue
    const { name, closed } = cleanCourseName(r.courseName)
    const p = byKey.get(key) ?? { name, closed, rounds: [] }
    p.rounds.push(r)
    byKey.set(key, p)
  }
  return [...byKey.values()].sort((a, b) => b.rounds.length - a.rounds.length || a.name.localeCompare(b.name))
}

export function newPlayedCourse(p: Played, shots: Shot[], now = Date.now()): Course {
  const has18 = p.rounds.some((r) => r.holeStrokes.length === 18)
  const holes = has18 ? 18 : 9
  const historyPar = parFrom(p.rounds, holes)
  // Stand-in pars: 4s, or 3s on a par-3 course, until they're filled in.
  const perHole = historyPar ? Math.min(5, Math.max(3, Math.round(historyPar / holes))) : 4
  const spot = spotFromShots(new Set(p.rounds.map((r) => r.id)), shots)
  const course: Course = {
    id: `played-${slug(p.name)}`,
    name: p.name,
    center: spot ?? NOWHERE,
    tees: [...PLAYED_TEES],
    nines: has18 ? [standInNine('Front', perHole), standInNine('Back', perHole)] : [standInNine('Nine', perHole)],
    note: p.closed ? '18Birdies lists this course as closed.' : undefined,
    updatedAt: now,
    source: '18birdies',
    parsUnchecked: true,
  }
  if (!course.note) delete course.note
  if (!spot) course.unplaced = true
  if (historyPar) course.historyPar = historyPar
  return course
}

/**
 * Adds a course for each course in your history that the list doesn't have
 * yet, matched loosely by name, so Star Hill isn't added twice. Courses
 * already in the list are left as they are, except that one still waiting
 * to be found takes its spot from your shots once there are enough.
 */
export function addPlayedCourses(courses: Course[], history: PastRound[], shots: Shot[], now = Date.now()): Course[] {
  const played = playedCourseNames(history)
  if (!played.length) return courses
  const keys = new Map(courses.map((c) => [courseKey(c.name), c]))
  const ids = new Set(courses.map((c) => c.id))
  let changed = false
  const out = courses.map((c) => {
    if (!c.unplaced) return c
    const p = played.find((x) => courseKey(x.name) === courseKey(c.name))
    const spot = p && spotFromShots(new Set(p.rounds.map((r) => r.id)), shots)
    if (!spot) return c
    changed = true
    const { unplaced: _, ...rest } = c
    return { ...rest, center: spot }
  })
  for (const p of played) {
    if (out.length >= MAX_PLAYED_COURSES) break
    if (keys.has(courseKey(p.name))) continue
    const course = newPlayedCourse(p, shots, now)
    // Two names that tidy to the same id: keep them apart.
    let id = course.id
    for (let n = 2; ids.has(id); n++) id = `${course.id}-${n}`
    course.id = id
    ids.add(id)
    keys.set(courseKey(p.name), course)
    out.push(course)
    changed = true
  }
  return changed ? out : courses
}

/** How many imported rounds you've played at a course. */
export function roundsAt(course: Course, history: PastRound[]): number {
  const key = courseKey(course.name)
  return history.filter((r) => r.courseName && courseKey(r.courseName) === key).length
}
