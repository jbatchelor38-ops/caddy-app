import { describe, expect, it } from 'vitest'
import { fallbackQuery, mergePlaces, parsePlaces } from '../data/findCourse'
import { applyOsmHoles } from '../data/osm'
import { addPlayedCourses, cleanCourseName, courseKey, roundsAt } from '../data/playedCourses'
import { starHillCourse } from '../data/starHill'
import type { PastRound, Shot } from '../domain/types'
import { sanitize } from '../state/data'

const round = (id: string, courseName: string, holes: 9 | 18, strokes = holes * 5, toPar?: number): PastRound => ({
  id: `18birdies:${id}`,
  source: '18birdies',
  at: 1_700_000_000_000,
  courseName,
  holeStrokes: Array.from({ length: holes }, () => strokes / holes),
  strokes,
  ...(toPar !== undefined ? { toPar } : {}),
})

const shot = (roundId: string, from: [number, number]): Shot => ({
  id: `${roundId}:${from.join()}`,
  source: '18birdies',
  at: 1,
  roundId: `18birdies:${roundId}`,
  clubName: '7 Iron',
  from,
})

describe('courses from imported rounds', () => {
  it('tidies names and spots closed courses', () => {
    expect(cleanCourseName('  Maple   Run Golf Club ')).toEqual({ name: 'Maple Run Golf Club', closed: false })
    expect(cleanCourseName('(CLOSED Old Mill Country Club')).toEqual({ name: 'Old Mill Country Club', closed: true })
    expect(cleanCourseName('Closed Creek Golf Course').closed).toBe(false)
  })

  it('matches names loosely', () => {
    expect(courseKey('Star Hill Golf Club')).toBe(courseKey('Star Hill GC'))
    expect(courseKey('Oak & Ash Country Club')).toBe(courseKey('Oak and Ash'))
    expect(courseKey('Oak Ridge')).not.toBe(courseKey('Pine Ridge'))
  })

  it('adds every course once, most played first, without a second Star Hill', () => {
    const history = [
      round('1', 'Maple Run Golf Club', 18, 90, 18),
      round('2', 'Maple Run Golf Club', 18, 88, 16),
      round('3', 'Maple Run Golf Club', 9),
      round('4', 'Pebble Pond Par 3', 9, 30, 3),
      round('5', 'Star Hill Golf Club', 18),
      round('6', 'Unknown course', 18),
    ]
    const courses = addPlayedCourses([starHillCourse()], history, [], 5)
    expect(courses.map((c) => c.name)).toEqual(['Star Hill Golf Club', 'Maple Run Golf Club', 'Pebble Pond Par 3'])
    const [, maple, pond] = courses
    expect(maple.nines.map((n) => n.name)).toEqual(['Front', 'Back'])
    expect(maple.historyPar).toBe(72)
    expect(maple.nines[0].holes.every((h) => h.par === 4 && !h.tee)).toBe(true)
    expect(maple.unplaced).toBe(true)
    expect(maple.parsUnchecked).toBe(true)
    expect(maple.source).toBe('18birdies')
    // A 9-hole par-27 course gets 3s.
    expect(pond.nines).toHaveLength(1)
    expect(pond.historyPar).toBe(27)
    expect(pond.nines[0].holes.every((h) => h.par === 3)).toBe(true)
    expect(roundsAt(maple, history)).toBe(3)
    // Running again adds nothing.
    expect(addPlayedCourses(courses, history, [])).toBe(courses)
  })

  it('places a course from your own tracked shots there', () => {
    const history = [round('1', 'Maple Run', 18)]
    const shots = [shot('1', [-77.01, 34.5]), shot('1', [-77.02, 34.51]), shot('1', [-77.03, 34.52]), shot('9', [10, 10])]
    const [c] = addPlayedCourses([], history, shots)
    expect(c.unplaced).toBeUndefined()
    expect(c.center).toEqual([-77.02, 34.51])
    // And an unplaced one gets its spot once enough shots are in.
    const [later] = addPlayedCourses([{ ...c, center: [0, 0], unplaced: true }], history, shots)
    expect(later.unplaced).toBeUndefined()
    expect(later.center).toEqual([-77.02, 34.51])
  })

  it('fills them in when saved data loads, keeping what you changed', () => {
    const history = [round('1', 'Maple Run', 18), round('2', 'Maple Run', 18)]
    const { data } = sanitize({ courses: [starHillCourse()], history })
    expect(data.courses.map((c) => c.name)).toEqual(['Star Hill Golf Club', 'Maple Run'])
    const maple = { ...data.courses[1], center: [-78, 35] as [number, number], unplaced: undefined, name: 'Maple Run' }
    const again = sanitize({ ...data, courses: [data.courses[0], maple] }).data
    expect(again.courses).toHaveLength(2)
    expect(again.courses[1].center).toEqual([-78, 35])
    expect(again.courses[1].unplaced).toBeUndefined()
    // Junk flags are dropped.
    const junk = sanitize({ courses: [{ ...maple, unplaced: 'yes', historyPar: 1e9, source: 'x' }] }).data.courses[0]
    expect(junk.unplaced).toBeUndefined()
    expect(junk.historyPar).toBeUndefined()
    expect(junk.source).toBeUndefined()
  })

  it('takes OpenStreetMap pars for stand-in pars only', () => {
    const [c] = addPlayedCourses([], [round('1', 'Maple Run', 9)], [])
    const osm = Array.from({ length: 9 }, (_, i) => ({ ref: i + 1, par: i === 0 ? 5 : 4, tee: [0, 0] as [number, number], green: { middle: [0, 0.001] as [number, number] } }))
    const { course, pars, filled } = applyOsmHoles(c, osm)
    expect(pars).toBe(9)
    expect(filled).toBe(9)
    expect(course.nines[0].holes[0].par).toBe(5)
    expect(course.parsUnchecked).toBeUndefined()
    // A course with real pars keeps them.
    const star = starHillCourse()
    expect(applyOsmHoles(star, [{ ...osm[0], par: 6 }]).course.nines[0].holes[0].par).toBe(star.nines[0].holes[0].par)
  })
})

describe('finding a course on the map', () => {
  it('lists golf courses first and drops junk', () => {
    const places = parsePlaces([
      { lat: '35.1', lon: '-78.2', name: 'Maple Run', display_name: 'Maple Run, Main Street, Smithville, Wake County, North Carolina, 27500, United States', category: 'highway', type: 'residential' },
      { lat: '35.2', lon: '-78.3', name: 'Maple Run Golf Club', display_name: 'Maple Run Golf Club, Smithville, Wake County, North Carolina, 27500, United States', category: 'leisure', type: 'golf_course' },
      { lat: 'x', lon: '1' },
      null,
    ])
    expect(places.map((p) => p.name)).toEqual(['Maple Run Golf Club', 'Maple Run'])
    expect(places[0]).toMatchObject({ golf: true, center: [-78.3, 35.2], where: 'Smithville, Wake County, North Carolina' })
    expect(parsePlaces({ error: 'x' })).toEqual([])
  })

  it('tries a shorter name', () => {
    expect(fallbackQuery('Ayden Golf & Country Club')).toBe('Ayden golf')
    expect(fallbackQuery('Golf Club')).toBeUndefined()
  })

  it('merges two searches without repeats', () => {
    const a = parsePlaces([{ lat: '1', lon: '2', name: 'A', category: 'place', type: 'town' }])
    const b = parsePlaces([
      { lat: '1', lon: '2', name: 'A again' },
      { lat: '3', lon: '4', name: 'B', category: 'leisure', type: 'golf_course' },
    ])
    expect(mergePlaces(a, b).map((p) => p.name)).toEqual(['B', 'A'])
  })
})
