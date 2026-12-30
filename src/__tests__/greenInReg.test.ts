import { describe, expect, it } from 'vitest'
import { isGreenInRegulation, missedGreen, totals, upDownResult } from '../domain/scoring'
import { readTold } from '../domain/spoken'
import { caddyContext } from '../state/caddyContext'
import { defaults, sanitize } from '../state/data'
import { starHillCourse } from '../data/starHill'
import type { Hole } from '../domain/types'

const par4 = { number: 1, par: 4, green: {} } as unknown as Hole

describe('green in regulation answer', () => {
  it('works it out from strokes and putts when not tapped', () => {
    expect(isGreenInRegulation(par4, { strokes: 4, putts: 2 })).toBe(true)
    expect(isGreenInRegulation(par4, { strokes: 5, putts: 2 })).toBe(false)
  })
  it('lets the tapped answer win', () => {
    expect(isGreenInRegulation(par4, { strokes: 5, putts: 2, green: 'hit' })).toBe(true)
    expect(isGreenInRegulation(par4, { strokes: 4, putts: 2, green: 'short' })).toBe(false)
    expect(missedGreen(par4, { strokes: 5, green: 'long' })).toBe(true)
    expect(missedGreen(par4, { strokes: 4, green: 'hit' })).toBe(false)
  })
  it('counts a tapped answer in the totals without putts', () => {
    const t = totals([par4, par4], [{ strokes: 4, green: 'hit' }, { strokes: 5, green: 'short' }])
    expect(t.girChances).toBe(2)
    expect(t.greensInReg).toBe(1)
  })
})

describe('no chance at the green', () => {
  it('counts as a missed green', () => {
    expect(isGreenInRegulation(par4, { strokes: 6, putts: 2, green: 'noChance' })).toBe(false)
    expect(missedGreen(par4, { strokes: 6, green: 'noChance' })).toBe(true)
    expect(upDownResult(par4, { strokes: 5, putts: 1, green: 'noChance', upDown: true })).toBe(true)
    const t = totals([par4, par4], [{ strokes: 4, green: 'hit' }, { strokes: 7, green: 'noChance' }])
    expect([t.greensInReg, t.girChances]).toEqual([1, 2])
  })

  const read = (t: string) => readTold(t, { bag: [], par: () => 4, that: 4, last: 3 })
  it.each([
    ['I got a six with two putts, no chance at the green.', { strokes: 6, putts: 2, green: 'noChance' }],
    ['I had no chance to hit the green in regulation', { green: 'noChance' }],
    ['Seven, I couldn\u2019t reach the green in regulation', { green: 'noChance' }],
    ['no chance at the green', { green: 'noChance' }],
    ['hit the green in regulation', { green: 'hit' }],
  ])('hears "%s"', (t, score) => expect(read(t)).toMatchObject({ kind: 'score', score }))
  it('leaves a shot\u2019s story as a note', () => {
    expect(read('No chance at the green so I punched out sideways')?.kind).not.toBe('score')
  })

  it('is kept when saved data is read, and gives no miss direction', () => {
    const course = starHillCourse()
    const scores = course.nines[0].holes.map((h) => ({ strokes: h.par + 2, putts: 2, green: 'noChance' as const }))
    const round = { id: 'r1', courseId: course.id, courseName: course.name, nineOrder: [0], tee: 'White', startedAt: 1000, finishedAt: 2000, current: 8, scores }
    const { data } = sanitize({ ...defaults(), courses: [course], rounds: [round] })
    expect(data.rounds[0].scores[0].green).toBe('noChance')
    const g = caddyContext(data).greens
    expect(g).toMatchObject({ hit: 0, short: 0, long: 0, tracked: 9 })
    expect(g.depth).toBeUndefined()
  })
})
