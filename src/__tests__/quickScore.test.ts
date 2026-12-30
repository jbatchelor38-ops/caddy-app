import { describe, expect, it } from 'vitest'
import { atNextTee, blankHoles, quickAsk, quickPicks, quickTap } from '../domain/quickScore'
import type { Hole, LngLat, Round } from '../domain/types'
import { METERS_PER_YARD, offset } from '../geo/geo'
import { groupWaiting } from '../state/log'

const tee: LngLat = [-77, 34.6]
const at = (y: number, x = 0): LngLat => offset(offset(tee, y * METERS_PER_YARD, 0), x * METERS_PER_YARD, 90)
const hole: Hole = { number: 1, par: 4, tee, green: { front: at(385), middle: at(400), back: at(415) } }

describe('a hole in one or two taps', () => {
  it('asks for the score, then the putts, then nothing', () => {
    const picks = quickPicks(hole, {})
    expect(quickAsk({})).toBe('score')
    expect(picks.map((p) => p.value)).toEqual([3, 4, 5, 6, 7])
    const one = quickTap(hole, {}, picks[2])
    expect(one).toEqual({ strokes: 5 })
    expect(quickAsk(one)).toBe('putts')
    const two = quickTap(hole, one, quickPicks(hole, one)[2])
    expect(two).toMatchObject({ strokes: 5, putts: 2 })
    expect(quickAsk(two)).toBeUndefined()
  })
  it('asks only for the putts when every shot was tracked, and counts a penalty', () => {
    const hint = { shots: 3, fairway: 'left' as const }
    expect(quickAsk({ penalties: 1 }, hint)).toBe('putts')
    const picks = quickPicks(hole, { penalties: 1 }, hint)
    expect(picks.map((p) => p.strokes)).toEqual([4, 5, 6, 7, 8])
    expect(quickTap(hole, { penalties: 1 }, picks[2], hint)).toMatchObject({ strokes: 6, putts: 2, penalties: 1, fairway: 'left' })
    expect(quickTap(hole, { fairway: 'hit' }, picks[2], hint).fairway).toBe('hit')
  })
  it('never offers as many putts as strokes, or a score the putts rule out', () => {
    expect(quickPicks({ ...hole, par: 3 }, { strokes: 2 }).map((p) => p.value)).toEqual([0, 1])
    expect(quickPicks({ ...hole, par: 3 }, { putts: 3 }).map((p) => p.value)).toEqual([4, 5, 6])
  })
  it('settles up and down when the putts say so', () => {
    expect(quickTap(hole, { strokes: 5 }, { value: 2, strokes: 5 }).upDown).toBe(false)
    expect(quickTap(hole, { strokes: 4 }, { value: 1, strokes: 4 }).upDown).toBeUndefined()
  })
})

describe('the next tee from the cart', () => {
  const next: Hole = { number: 2, par: 4, tee: at(470, 10), green: { middle: at(800) } }
  it('counts from farther away once this hole is done', () => {
    expect(atNextTee(at(445), hole, next)).toBe(false)
    expect(atNextTee(at(445), hole, next, true)).toBe(true)
  })
  it('stays quiet on and beside the green', () => {
    expect(atNextTee(at(415), hole, next, true)).toBe(false)
    expect(atNextTee(at(432), hole, next, true)).toBe(false)
  })
})

describe('waiting for the group', () => {
  const round = (a: (number | null)[]): Round => ({ id: 'r', courseId: 'c', courseName: 'C', nineOrder: [0], tee: 'White', startedAt: 0, scores: [], current: 0, group: [{ id: 'p', name: 'Mike', strokes: a }] })
  it('waits only when you keep their scores', () => {
    expect(groupWaiting(round([null, null]), 0)).toBe(true)
    expect(groupWaiting(round([4, null]), 1)).toBe(true)
    expect(groupWaiting(round([4, 5]), 1)).toBe(false)
    expect(groupWaiting(round([null, null]), 1)).toBe(false)
  })
})

describe('holes with no score before you finish', () => {
  const card = (...n: (number | 0)[]) => n.map((strokes) => (strokes ? { strokes } : {}))
  it('finds the ones you played past, and a forgotten last hole or two', () => {
    expect(blankHoles(card(4, 0, 5, 4, 0, 4, 4, 5, 0), 9)).toEqual([1, 4, 8])
  })
  it('leaves the holes you never played alone', () => {
    expect(blankHoles(card(4, 5, 0, 4, 0, 0, 0, 0, 0), 9)).toEqual([2])
    expect(blankHoles([], 9)).toEqual([])
  })
})
