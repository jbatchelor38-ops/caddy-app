import { describe, expect, it } from 'vitest'
import { suggestGoal } from '../domain/goal'
import type { Course, Round } from '../domain/types'
import { defaults } from '../state/data'
import type { AppData } from '../state/data'
import { usualNines, usualTee } from '../state/plan'
import { finishRound, leftOver } from '../state/round'

// Made-up data only.
const nine = (name: string) => ({ name, holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: 4, handicap: i + 1, green: {} })) })
const course: Course = { id: 'c1', name: 'Made-up Links', center: [-100, 40], tees: ['Blue', 'White', 'Gold'], updatedAt: 1, nines: [nine('A'), nine('B'), nine('C')] }
let n = 0
const round = (over: Partial<Round>): Round => ({ id: `r${++n}`, courseId: 'c1', courseName: 'x', nineOrder: [0, 1], tee: 'White', startedAt: n, current: 0, scores: [], ...over })
const data = (...rounds: Round[]): AppData => ({ ...defaults(), courses: [course], rounds })

describe('round setup remembers', () => {
  it('the nines you played here last, for the length you want', () => {
    const d = data(round({ nineOrder: [2, 0], startedAt: 50 }), round({ nineOrder: [1], startedAt: 60 }), round({ nineOrder: [0, 1], startedAt: 40 }), round({ courseId: 'other', nineOrder: [1, 2], startedAt: 90 }))
    expect(usualNines(d, course)).toEqual([1])
    expect(usualNines(d, course, 2)).toEqual([2, 0])
    expect(usualNines(d, course, 1)).toEqual([1])
    expect(usualNines(data(), course)).toBeUndefined()
  })
  it('skips nines the course no longer has', () => {
    expect(usualNines(data(round({ nineOrder: [3, 0], startedAt: 9 }), round({ nineOrder: [1, 0], startedAt: 8 })), course, 2)).toEqual([1, 0])
  })
  it('the tees you played here last, if they still exist', () => {
    expect(usualTee(data(round({ tee: 'Gold', startedAt: 9 }), round({ tee: 'Blue', startedAt: 8 })), course)).toBe('Gold')
    expect(usualTee(data(round({ tee: 'Gone', startedAt: 9 })), course)).toBe('White')
  })
})

describe('the suggested goal', () => {
  it('is the next five under your average', () => {
    expect(suggestGoal([98, 97, 99])).toEqual({ goal: { kind: 'break', target: 94 }, average: 98, rounds: 3 })
    expect(suggestGoal([95, 95, 95])!.goal.target).toBe(89)
    expect(suggestGoal([96, 95, 95])!.goal.target).toBe(94)
    expect(suggestGoal([101, 104, 102])!.goal.target).toBe(99)
  })
  it('looks at the last ten, and needs three', () => {
    expect(suggestGoal([90, 91])).toBeUndefined()
    expect(suggestGoal([130, 130, ...Array(10).fill(92)])).toMatchObject({ average: 92, rounds: 10 })
  })
  it('is always better than the average, by six at most', () => {
    for (let a = 70; a < 130; a++) {
      const gap = a - suggestGoal([a, a, a])!.goal.target
      expect(gap).toBeGreaterThan(0)
      expect(gap).toBeLessThanOrEqual(6)
    }
  })
})

describe('a round left open', () => {
  it('is only one from long ago that isn\u2019t finished', () => {
    const now = 1e12
    expect(leftOver(round({ startedAt: now - 5 * 3600e3 }), now)).toBe(false)
    expect(leftOver(round({ startedAt: now - 13 * 3600e3 }), now)).toBe(true)
    expect(leftOver(round({ startedAt: 1, finishedAt: 2 }), now)).toBe(false)
  })
  it('keeps its scores when finished', () => {
    const r = round({ scores: [{ strokes: 5 }] })
    const d = finishRound({ ...data(r), activeRoundId: r.id }, r.id, 77)
    expect(d.rounds[0]).toEqual({ ...r, finishedAt: 77 })
    expect(d.activeRoundId).toBeUndefined()
  })
})
