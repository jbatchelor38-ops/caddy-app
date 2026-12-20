import { describe, expect, it } from 'vitest'
import { STAR_HILL_ID, starHillCourse } from '../data/starHill'
import type { Course } from '../domain/types'
import { holeMapped, mappedHoleCount, readVault, restoreMaps, vaultOf, withBuiltInStarHill } from '../state/maps'

/** Star Hill with the first two Lakes holes and Sands 9 mapped. */
function mapped(): Course {
  const c = starHillCourse()
  const nines = c.nines.map((n) => ({ ...n, holes: n.holes.map((h) => ({ ...h })) }))
  nines[0].holes[0] = { ...nines[0].holes[0], tee: [-77.06, 34.7], green: { middle: [-77.059, 34.701] } }
  nines[0].holes[1] = { ...nines[0].holes[1], green: { front: [-77.05, 34.7] }, hazards: [{ id: 'w1', kind: 'water', a: [-77.051, 34.7] }] }
  nines[2].holes[8] = { ...nines[2].holes[8], fairway: [-77.04, 34.71] }
  return { ...c, nines }
}

describe('map vault', () => {
  it('counts mapped holes', () => {
    expect(mappedHoleCount(starHillCourse())).toBe(0)
    expect(mappedHoleCount(mapped())).toBe(3)
  })

  it('brings back every lost hole map after an update wipes them', () => {
    const { courses, restored } = restoreMaps([starHillCourse()], vaultOf([mapped()]).courses)
    expect(restored).toBe(3)
    expect(courses[0].nines[0].holes[0].tee).toEqual([-77.06, 34.7])
    expect(courses[0].nines[0].holes[1].hazards).toHaveLength(1)
    expect(courses[0].nines[2].holes[8].fairway).toEqual([-77.04, 34.71])
    // Scorecard parts stay the app's own.
    expect(courses[0].nines[0].holes[0].par).toBe(4)
  })

  it('never overwrites a hole that has its own map', () => {
    const here = starHillCourse()
    here.nines[0].holes[0] = { ...here.nines[0].holes[0], green: { middle: [-77.1, 34.8] } }
    const { courses, restored } = restoreMaps([here], [mapped()])
    expect(restored).toBe(2)
    expect(courses[0].nines[0].holes[0].green).toEqual({ middle: [-77.1, 34.8] })
    expect(courses[0].nines[0].holes[0].tee).toBeUndefined()
  })

  it('matches nines by name, so reordered nines still line up', () => {
    const here = starHillCourse()
    const flipped = { ...here, nines: [here.nines[2], here.nines[0], here.nines[1]] }
    const { courses } = restoreMaps([flipped], [mapped()])
    expect(courses[0].nines[0].name).toBe('Sands')
    expect(courses[0].nines[0].holes[8].fairway).toEqual([-77.04, 34.71])
    expect(courses[0].nines[1].holes[0].tee).toEqual([-77.06, 34.7])
  })

  it('adds back a mapped course that went missing, and nothing that has no maps', () => {
    const other: Course = { ...mapped(), id: 'my-other-course', name: 'Other' }
    const { courses, restored } = restoreMaps([starHillCourse()], [other, { ...starHillCourse(), id: 'empty' }])
    expect(courses.map((c) => c.id)).toEqual([STAR_HILL_ID, 'my-other-course'])
    expect(restored).toBe(3)
  })

  it('changes nothing when nothing is missing', () => {
    const here = [mapped()]
    const r = restoreMaps(here, [mapped()])
    expect(r.restored).toBe(0)
    expect(r.courses).toBe(here)
  })

  it('keeps only mapped courses in the vault, and reads back only a good vault', () => {
    const v = vaultOf([mapped(), { ...starHillCourse(), id: 'blank' }], 5)
    expect(v.courses.map((c) => c.id)).toEqual([STAR_HILL_ID])
    expect(readVault(JSON.parse(JSON.stringify(v)))?.savedAt).toBe(5)
    expect(readVault({ version: 2, savedAt: 1, courses: [] })).toBeUndefined()
    expect(readVault('junk')).toBeUndefined()
  })

  it('fills a fresh Star Hill from the built-in map, but never one you have started mapping', () => {
    const baked = [{ name: 'Pines', holes: [{ number: 3, green: { middle: [-77.0, 34.7] as [number, number] } }] }]
    const fresh = withBuiltInStarHill([starHillCourse()], baked)
    expect(fresh.restored).toBe(1)
    expect(holeMapped(fresh.courses[0].nines[1].holes[2])).toBe(true)
    expect(fresh.courses[0].nines[1].holes[2].par).toBe(4)
    expect(withBuiltInStarHill([mapped()], baked).restored).toBe(0)
    expect(withBuiltInStarHill([starHillCourse()], []).restored).toBe(0)
  })
})
