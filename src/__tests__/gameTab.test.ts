import { describe, expect, it } from 'vitest'
import { starHillCourse } from '../data/starHill'
import { dispersion } from '../domain/dispersion'
import { scoreMix } from '../domain/scoreMix'
import type { Club, LngLat, Round, Shot } from '../domain/types'
import { clubFor, wedgeChart } from '../domain/wedges'

const club = (name: string, carry: number): Club => ({ id: name, name, carry, enabled: true })
const bag = [club('Driver', 220), club('7 Iron', 140), club('9 Iron', 120), club('PW', 105), club('SW', 80), club('Putter', 0)]
const clubs = bag.map((c) => ({ club: c, carry: c.carry }))

describe('wedge part swings', () => {
  it('works out each swing from the full carry, wedges only', () => {
    const rows = wedgeChart(clubs)
    expect(rows.map((r) => r.club.name)).toEqual(['PW', 'SW'])
    expect(rows[0].part).toEqual([89, 71, 47])
  })
})

describe('which club', () => {
  it('picks a full swing when one is close', () => {
    const r = clubFor(118, clubs)!
    expect(r.best.club.name).toBe('9 Iron')
    expect(r.best.swing).toBeUndefined()
    expect(r.off).toBe(2)
  })
  it('picks a part-swing wedge for short yardages', () => {
    const r = clubFor(70, clubs)!
    expect(r.best.club.name).toBe('PW')
    expect(r.best.swing?.key).toBe('half')
  })
  it('never picks the putter, and needs a yardage', () => {
    expect(clubFor(5, clubs)!.best.club.name).not.toBe('Putter')
    expect(clubFor(0, clubs)).toBeUndefined()
  })
})

describe('score mix', () => {
  const course = starHillCourse()
  const holes = course.nines[0].holes.concat(course.nines[1].holes)
  // Par on every hole except a bogey on each par 3 and a double on the first hole.
  const scores = holes.map((h, i) => ({ strokes: h.par + (h.par === 3 ? 1 : 0) + (i === 0 ? 2 : 0), penalties: i === 0 ? 1 : 0 }))
  const round: Round = { id: 'r', courseId: course.id, courseName: course.name, nineOrder: [0, 1], tee: 'White', startedAt: 1, finishedAt: 2, scores, current: 17 }

  it('counts each kind of score and scores by par', () => {
    const m = scoreMix([round], [course])
    expect(m.holes).toBe(18)
    const par3s = holes.filter((h) => h.par === 3).length
    expect(m.counts.bogey + m.counts.double + m.counts.worse).toBe(par3s + 1)
    expect(m.byPar.find((p) => p.par === 3)!.toPar).toBeGreaterThanOrEqual(1)
    expect(m.hardest).toBe(3)
    expect(m.penaltiesPer18).toBe(1)
  })
  it('skips unfinished rounds and stand-in pars', () => {
    expect(scoreMix([{ ...round, finishedAt: undefined }], [course]).holes).toBe(0)
    expect(scoreMix([round], [{ ...course, parsUnchecked: true }]).holes).toBe(0)
  })
})

describe('miss pattern', () => {
  const from: LngLat = [-77.06, 34.69]
  // About 150 yd north, then shots finishing left of it.
  const aim: LngLat = [-77.06, 34.69 + 0.00123]
  const shot = (dx: number, i: number): Shot => ({ id: `s${i}`, source: 'app', at: i, clubName: '7 Iron', from, aim, to: [aim[0] + dx, aim[1]] })
  it('names a left miss once there are enough shots', () => {
    const shots = [-0.00025, -0.0003, -0.0002, -0.00028, 0].map(shot)
    const d = dispersion(shots)
    expect(d.points).toHaveLength(5)
    expect(d.left).toBe(4)
    expect(d.verdict).toMatch(/left/)
  })
  it('leaves out switched-off shots and says nothing with too few', () => {
    const d = dispersion([{ ...shot(-0.0003, 1), excluded: true }, shot(0, 2)])
    expect(d.points).toHaveLength(1)
    expect(d.verdict).toBeUndefined()
  })
})
