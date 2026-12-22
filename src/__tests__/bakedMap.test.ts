import { describe, expect, it } from 'vitest'
import { STAR_HILL_MAP } from '../data/starHillMap'
import { starHillCourse } from '../data/starHill'
import { metersBetween, yardsBetween } from '../geo/geo'
import { defaults } from '../state/data'
import { hasUserData } from '../state/backup'
import { courseMapStatus, isBuiltInMap, withBuiltInStarHill } from '../state/maps'

const { courses, restored } = withBuiltInStarHill([starHillCourse()])
const course = courses[0]

describe('the Star Hill map that ships with the app', () => {
  it('maps all 27 holes fully', () => {
    expect(restored).toBe(27)
    expect(courseMapStatus(course)).toEqual({ full: 27, partial: 0, total: 27 })
  })
  it('has nothing in it but map points', () => {
    for (const n of STAR_HILL_MAP) for (const h of n.holes) expect(Object.keys(h).filter((k) => !['number', 'tee', 'fairway', 'green', 'hazards'].includes(k))).toEqual([])
  })
  it('keeps every point near the course, and greens the right way round', () => {
    for (const n of course.nines) {
      for (const h of n.holes) {
        const pts = [h.tee!, h.green.front!, h.green.middle!, h.green.back!, ...(h.fairway ? [h.fairway] : []), ...(h.hazards ?? []).flatMap((z) => (z.b ? [z.a, z.b] : [z.a]))]
        for (const p of pts) expect(metersBetween(p, course.center)).toBeLessThan(2500)
        const from = h.fairway ?? h.tee!
        expect(yardsBetween(from, h.green.front!), `${n.name} ${h.number}`).toBeLessThan(yardsBetween(from, h.green.back!))
        expect(yardsBetween(h.green.front!, h.green.back!)).toBeLessThan(70)
      }
    }
  })
  it("isn't counted as your own work until you change it", () => {
    expect(isBuiltInMap(course)).toBe(true)
    expect(hasUserData({ ...defaults(), courses })).toBe(false)
    const moved = structuredClone(course)
    moved.nines[0].holes[0].tee = [-77.0581, 34.7031]
    expect(hasUserData({ ...defaults(), courses: [moved] })).toBe(true)
  })
})
