import { describe, expect, it } from 'vitest'
import { nearbyQuery, parseNearby } from '../data/findCourse'
import { applyOsmHoles } from '../data/osm'
import type { OsmHole } from '../data/osm'
import { STAR_HILL_ID } from '../data/starHill'
import { roundRating } from '../domain/handicap'
import { roundHoles, totals } from '../domain/scoring'
import type { Course, LngLat, Round } from '../domain/types'
import { greenSpot, trueMiddle } from '../geo/geo'
import { coursesJson, parseBackup } from '../state/backup'
import { addNine, addTee, applyCardToPastRounds, canDeleteCourse, canRemoveNine, courseSections, deleteCourse, editCourse, mergeCourses, newCourse, placeCourse, putCourseBack, removeLastNine, removeTee, renameTee, roundsOnOldCard, sameCourse, teeNameProblem, usualCourse } from '../state/courseLibrary'
import { defaults, sanitize } from '../state/data'
import type { AppData } from '../state/data'
import { holeMapStatus, mapStatusLabel, missingOnHole } from '../state/maps'
import { nineChoices } from '../state/round'
import { draftOf, restoreOriginal, saveDraft, setLayout } from '../state/roundEdit'
import { courseAverages } from '../state/stats'
import { tracking } from '../state/tracking'

const T = Date.UTC(2026, 5, 1)
const HERE: LngLat = [-77, 34.7]
const round = (over: Partial<Round> = {}): Round => ({
  id: 'r1', courseId: STAR_HILL_ID, courseName: 'Star Hill Golf Club', nineOrder: [0, 1], tee: 'White',
  startedAt: T, finishedAt: T + 1, current: 17, scores: Array.from({ length: 18 }, () => ({ strokes: 5, putts: 2 })), ...over,
})
const app = (over: Partial<AppData> = {}): AppData => ({ ...defaults(), rounds: [round()], ...over })
const star = (d: AppData) => d.courses.find((c) => c.id === STAR_HILL_ID)!
const setPar = (par: number) => (c: Course): Course => ({ ...c, nines: c.nines.map((n, i) => (i ? n : { ...n, holes: n.holes.map((h, k) => (k ? h : { ...h, par, yards: { ...h.yards, White: 999 } })) })) })
const toPar = (d: AppData) => {
  const t = totals(roundHoles(d.rounds[0], star(d)), d.rounds[0].scores)
  return t.strokes - t.parPlayed
}

describe('changing a scorecard', () => {
  it('leaves finished rounds and the handicap as they were', () => {
    const d = app()
    const next = editCourse(d, STAR_HILL_ID, (c) => setPar(5)({ ...c, nines: c.nines.map((n) => ({ ...n, ratings: { ...n.ratings, White: { rating: 40, slope: 150 } } })) }))
    expect(star(next).nines[0].holes[0].par).toBe(5)
    expect(toPar(next)).toBe(toPar(d))
    expect(roundHoles(next.rounds[0], star(next))[0].yards!.White).toBe(347)
    expect(roundRating(star(next), next.rounds[0])).toEqual(roundRating(star(d), d.rounds[0]))
    expect(tracking(next)).toMatchObject({ handicap: tracking(d).handicap, sg: tracking(d).sg })
    expect(courseAverages(next, STAR_HILL_ID)[0].holes[0].toPar).toBe(1)
  })
  it('keeps the first card through more changes, a save and a reload', () => {
    let d = editCourse(editCourse(app(), STAR_HILL_ID, setPar(5)), STAR_HILL_ID, setPar(3))
    d = sanitize(JSON.parse(JSON.stringify(d))).data
    expect(roundHoles(d.rounds[0], star(d))[0].par).toBe(4)
  })
  it('does not touch rounds for changes that are not on the card, or for the round going on', () => {
    const d = app()
    expect(editCourse(d, STAR_HILL_ID, (c) => ({ ...c, favorite: true })).rounds).toBe(d.rounds)
    const live = app({ rounds: [round({ finishedAt: undefined })] })
    expect(editCourse(live, STAR_HILL_ID, setPar(5)).rounds[0].card).toBeUndefined()
  })
  it('fills blanks in for past rounds, and follows real pars over stand-ins', () => {
    const c = newCourse([], { name: 'Pinecrest', nines: 2 }, T)
    const d = app({ courses: [c], rounds: [round({ courseId: c.id })] })
    const next = editCourse(d, c.id, setPar(5))
    expect(next.rounds[0].card).toBeUndefined()
    const real = editCourse(next, c.id, ({ parsUnchecked: _, ...x }) => x)
    const rated = editCourse(real, c.id, (x) => ({ ...x, nines: x.nines.map((n) => ({ ...n, ratings: { White: { rating: 35, slope: 120 } } })) }))
    expect(rated.rounds[0].card).toBeUndefined()
    expect(roundRating(rated.courses[0], rated.rounds[0])?.slope).toBe(120)
  })
  it('can put past rounds on the new card, and take that back', () => {
    const d = editCourse(app(), STAR_HILL_ID, setPar(5))
    expect(roundsOnOldCard(d, STAR_HILL_ID)).toHaveLength(1)
    const used = applyCardToPastRounds(d, STAR_HILL_ID)
    expect(toPar(used)).toBe(toPar(d) - 1)
    expect(putCourseBack(d, STAR_HILL_ID)(used)).toEqual(d)
  })
  it('works with Edit Round: a new layout drops the old card, the original keeps it', () => {
    const d = editCourse(app(), STAR_HILL_ID, setPar(5))
    const draft = draftOf(d, 'r1')!
    expect(setLayout(draft, star(d), [0, 1], 'Blue').round.card!.holes[0]).toEqual({ par: 4, handicap: 7 })
    const moved = saveDraft(d, setLayout(draft, star(d), [0, 2], 'White'), T)
    expect(moved.rounds[0].card).toBeUndefined()
    expect(restoreOriginal(moved, 'r1', T).rounds[0].card).toEqual(d.rounds[0].card)
  })
  it('keeps the card for a round whose original was here', () => {
    const c = newCourse([], { name: 'Pinecrest', nines: 2 }, T)
    const d = app({ courses: [...defaults().courses, c] })
    const moved = saveDraft(d, setLayout(draftOf(d, 'r1')!, c, [0, 1], 'White'), T)
    const next = restoreOriginal(editCourse(moved, STAR_HILL_ID, setPar(5)), 'r1', T)
    expect(roundHoles(next.rounds[0], star(next))[0].par).toBe(4)
  })
  it('throws out a damaged card', () => {
    const d = sanitize({ ...app(), rounds: [{ ...round(), card: { holes: [{ par: 40 }] } }] }).data
    expect(d.rounds[0].card).toBeUndefined()
  })
})

describe('tees and nines', () => {
  it('renames tees everywhere, rounds included, and undoes it', () => {
    const d = app()
    const next = renameTee(d, STAR_HILL_ID, 'White', 'Member')
    expect(star(next).tees).toEqual(['Blue', 'Member', 'Gold', 'Red'])
    expect(next.rounds[0].tee).toBe('Member')
    expect(roundRating(star(next), next.rounds[0])).toEqual(roundRating(star(d), d.rounds[0]))
    expect(putCourseBack(d, STAR_HILL_ID)(next)).toEqual(d)
  })
  it('refuses blank, taken and unsafe names', () => {
    const c = star(app())
    for (const n of ['', '  ', 'blue', '__proto__']) expect(teeNameProblem(c, n)).toBeTruthy()
    expect(addTee(c, ' Green ').tees).toContain('Green')
  })
  it('removing tees keeps past rounds rated', () => {
    const d = app()
    const next = editCourse(d, STAR_HILL_ID, (c) => removeTee(c, 'White'))
    expect(star(next).nines[0].holes[0].yards!.White).toBeUndefined()
    expect(roundRating(star(next), next.rounds[0])).toEqual(roundRating(star(d), d.rounds[0]))
  })
  it('adds a nine without hurting past rounds, and only removes one nobody played', () => {
    const d = app()
    const next = addNine(d, STAR_HILL_ID)
    expect(star(next).nines).toHaveLength(4)
    expect(toPar(next)).toBe(toPar(d))
    expect(tracking(next).sg).toEqual(tracking(d).sg)
    const c = newCourse([], { name: 'Pinecrest', nines: 3 }, T)
    expect(canRemoveNine(app({ courses: [c], rounds: [round({ courseId: c.id, nineOrder: [2] })] }), c)).toBe(false)
    expect(canRemoveNine(app({ courses: [c], rounds: [] }), c)).toBe(true)
    expect(removeLastNine(c).nines).toHaveLength(2)
  })
  it('plays a nine-hole course once or twice around, and any two nines in either order', () => {
    expect(nineChoices(['Nine']).map((x) => x.v)).toEqual(['0', '0,0'])
    expect(nineChoices(['A', 'B', 'C']).filter((x) => x.group === 18)).toHaveLength(6)
  })
})

describe('adding courses', () => {
  it('marks what is not known yet', () => {
    const c = newCourse([], { name: '  Oak   Hollow ', nines: 3 }, T)
    expect(c).toMatchObject({ id: 'course-oak-hollow', name: 'Oak Hollow', unplaced: true, parsUnchecked: true, source: 'added' })
    expect(c.nines).toHaveLength(3)
    expect(newCourse([c], { name: 'Oak Hollow', nines: 1 }).id).toBe('course-oak-hollow-2')
    expect(placeCourse(c, HERE).unplaced).toBeUndefined()
    expect(sanitize({ courses: [{ ...c, favorite: true }] }).data.courses[0]).toMatchObject({ favorite: true, source: 'added' })
  })
  it('knows a course already in the list, but not one far away with the same name', () => {
    const courses = [...defaults().courses, placeCourse(newCourse([], { name: 'Pinecrest', nines: 2 }, T), HERE)]
    expect(sameCourse(courses, 'Star Hill GC')?.id).toBe(STAR_HILL_ID)
    expect(sameCourse(courses, 'Pinecrest Golf Club', [-77.01, 34.7])).toBeTruthy()
    expect(sameCourse(courses, 'Pinecrest Golf Club', [-90, 40])).toBeUndefined()
  })
  it('deletes only courses you added with no rounds', () => {
    const c = newCourse([], { name: 'Pinecrest', nines: 2 }, T)
    const d = app({ courses: [...defaults().courses, c] })
    expect(deleteCourse(d, c.id).courses).toHaveLength(1)
    expect(canDeleteCourse(d, star(d))).toBe(false)
    const played = { ...d, rounds: [round({ courseId: c.id })] }
    expect(deleteCourse(played, c.id)).toBe(played)
  })
  it('lists nearby courses nearest first, and rounds where you are before sending it', () => {
    const el = (name: string | undefined, lat: number, lon: number) => ({ type: 'way' as const, id: 1, tags: { leisure: 'golf_course', ...(name ? { name } : {}) }, center: { lat, lon } })
    const got = parseNearby([el('Far', 35, -77), el('Near', 34.71, -77), el(undefined, 34.7, -77), el('Near', 34.7101, -77)], HERE)
    expect(got.map((p) => p.name)).toEqual(['Unnamed course', 'Near', 'Far'])
    expect(nearbyQuery([-77.123456, 34.698765])).toContain('34.70,-77.12')
    expect(nearbyQuery([-77.123456, 34.698765])).not.toContain('34.698')
  })
})

describe('honest maps', () => {
  const p = (n: number): LngLat => [-77, 34.7 + n / 1000]
  it('calls a hole mapped only with the tee and the whole green', () => {
    const h = { number: 1, par: 4, tee: p(0), green: { front: p(3) } }
    expect(holeMapStatus(h)).toBe('partial')
    expect(missingOnHole(h)).toEqual(['middle', 'back'])
    expect(greenSpot(h.green)).toBe('front')
    expect(trueMiddle(h.green)).toBeUndefined()
    expect(holeMapStatus({ ...h, green: { front: p(3), back: p(4) } })).toBe('full')
    expect(holeMapStatus({ number: 1, par: 4, green: {} })).toBe('none')
    expect(mapStatusLabel(defaults().courses[0])).toBe('No holes mapped')
  })
  const osm = (ref: number, n: number): OsmHole => ({ ref, par: 5, tee: p(n), green: { front: p(n + 1), middle: p(n + 2), back: p(n + 3) } })
  it('never writes over your mapping, and marks what came from OpenStreetMap', () => {
    const c = newCourse([], { name: 'Pinecrest', nines: 1, center: HERE }, T)
    c.nines[0].holes[0].tee = p(9)
    const { course } = applyOsmHoles(c, [osm(1, 0), osm(2, 20)])
    expect(course.nines[0].holes[0].tee).toEqual(p(9))
    expect(course.nines[0].holes[0].fromOsm).toBeUndefined()
    expect(course.nines[0].holes[1].fromOsm).toBe(true)
  })
  it('leaves a hole number found on two courses for you', () => {
    const c = newCourse([], { name: 'Pinecrest', nines: 1, center: HERE }, T)
    const r = applyOsmHoles(c, [osm(1, 0), osm(1, 30), osm(2, 60)])
    expect(r).toMatchObject({ filled: 1, unsure: 1 })
    expect(holeMapStatus(r.course.nines[0].holes[0])).toBe('none')
  })
  it('a course file fills a blank course but never one you set up', () => {
    const mk = (name: string, par: number) => {
      const c = placeCourse(newCourse([], { name, nines: 2 }, T), HERE)
      delete c.parsUnchecked
      c.nines[0].holes[0] = { number: 1, par, green: { middle: p(1) } }
      return c
    }
    const file = parseBackup(coursesJson({ ...defaults(), courses: [mk('Pinecrest Golf Club', 5), mk('Other', 3)] }, 'course-pinecrest-golf-club')).data.courses.filter((c) => c.id !== STAR_HILL_ID)
    expect(file).toHaveLength(1)
    const blank: Course = { ...newCourse([], { name: 'Pinecrest golf club', nines: 2 }, T), favorite: true, id: 'played-pinecrest', source: '18birdies' }
    const got = mergeCourses([blank], file)
    expect(got.restored).toBe(1)
    expect(got.courses).toHaveLength(1)
    expect(got.courses[0]).toMatchObject({ id: 'played-pinecrest', favorite: true, center: HERE })
    expect(got.courses[0].unplaced).toBeUndefined()
    expect(got.courses[0].nines[0].holes[0].par).toBe(5)
    const yours = mk('Pinecrest', 3)
    expect(mergeCourses([yours], file).courses[0].nines[0].holes[0]).toEqual(yours.nines[0].holes[0])
  })
})

describe('the course list', () => {
  it('shows each course once: favorites, recent, the rest', () => {
    const add = ['A', 'B', 'C', 'D', 'E'].map((n) => newCourse([], { name: `${n} Hollow`, nines: 1 }, T))
    add[0].favorite = true
    const d = app({
      courses: [...defaults().courses, ...add],
      rounds: add.map((c, i) => round({ id: `r${i}`, courseId: c.id, startedAt: T + i })),
    })
    const s = courseSections(d)
    expect(s.favorites.map((c) => c.name)).toEqual(['A Hollow'])
    expect(s.recent.map((c) => c.name)).toEqual(['E Hollow', 'D Hollow', 'C Hollow'])
    expect(s.others.map((c) => c.name)).toEqual(['Star Hill Golf Club', 'B Hollow'])
    expect(usualCourse(d)?.name).toBe('E Hollow')
  })
})
