import { describe, expect, it } from 'vitest'
import { starHillCourse } from '../data/starHill'
import { progressLabel } from '../domain/scoring'

const holes = starHillCourse().nines[0].holes

describe('scorecard progress label', () => {
  it('counts to the last hole scored', () => {
    expect(progressLabel(holes, [{ strokes: 4 }, { strokes: 5 }], false)).toBe('thru 2')
  })
  it('flags a skipped hole', () => {
    expect(progressLabel(holes, [{ strokes: 4 }, {}, { strokes: 5 }], false)).toBe('thru 3 · 1 missing')
  })
  it('says Final for a finished full round, or how many were played', () => {
    expect(progressLabel(holes, holes.map(() => ({ strokes: 4 })), true)).toBe('Final')
    expect(progressLabel(holes, [{ strokes: 4 }], true)).toBe(`1 of ${holes.length} holes`)
  })
})
