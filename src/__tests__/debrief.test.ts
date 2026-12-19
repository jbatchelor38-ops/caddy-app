import { describe, expect, it } from 'vitest'
import { debriefRound } from '../domain/debrief'
import type { HoleSG } from '../domain/strokesGained'
import type { Hole, HoleScore } from '../domain/types'

/** Made-up holes: pars and stroke indexes only. */
const holes: Hole[] = [4, 4, 3, 5, 4, 3, 4, 5, 4].map((par, i) => ({ number: i + 1, par, handicap: [5, 1, 9, 3, 7, 17, 11, 13, 15][i], green: {} }))
const s = (strokes: number, putts?: number, extra: Partial<HoleScore> = {}): HoleScore => ({ strokes, putts, ...extra })

describe('round debrief', () => {
  const scores = [s(5, 2), s(4, 2), s(5, 3), s(9, 3, { penalties: 2 }), s(6, 2, { fairway: 'left' }), s(3, 1), s(6, 3), s(7, 2, { penalties: 1 }), s(5, 2, { fairway: 'hit' })]

  it('adds up the score and the counts', () => {
    const d = debriefRound({ holes, scores, courseStrokes: 12 })
    expect([d.strokes, d.par, d.played]).toEqual([50, 36, 9])
    expect(d.target).toBe(48)
    expect(d.counts).toMatchObject({ birdies: 0, pars: 2, bogeys: 2, doubles: 5, threePutts: 3, penalties: 3 })
    expect(d.counts.fairways).toEqual({ hit: 1, chances: 2 })
  })
  it('finds where the strokes went, biggest first', () => {
    const d = debriefRound({ holes, scores })
    expect(d.leaks.map((l) => [l.title, l.strokes])).toEqual([
      ['Penalties', 3],
      ['Three-putts', 3],
      ['Big numbers', 2],
    ])
    expect(d.leaks[1].detail).toBe('3 three-putts')
    expect(d.practice).toMatch(/^Keeping it in play/)
  })
  it('judges big numbers and the best hole against your net par', () => {
    // 12 strokes on 9 holes: one on each, two on the 3 hardest.
    const d = debriefRound({ holes, scores, courseStrokes: 12 })
    // Hole 4 (9 on a par 5, two strokes) is a net double: it counts as nothing past it.
    expect(d.leaks.find((l) => l.title === 'Big numbers')).toBeUndefined()
    expect(d.best?.given).toBeGreaterThan(0)
  })
  it('picks the best hole, the hardest when tied', () => {
    const d = debriefRound({ holes, scores })
    // Par on hole 2 (index 1) and hole 6 (index 17): hole 2 is harder.
    expect(d.best?.hole.number).toBe(2)
  })
  it('compares strokes gained with golfers at your handicap when enough holes have it', () => {
    const sg: HoleSG[] = holes.map((h) => ({ long: h.par >= 4, shortGame: -0.2, putting: -0.6 }))
    const d = debriefRound({ holes, scores, sg, index: 24 })
    const putting = d.sg.find((l) => l.category === 'putting')!
    // 9 holes at −0.6 = −5.4; a typical 24 loses about 2.1 a round, half of that over nine.
    expect(putting.vsLevel).toBeCloseTo(-4.3, 1)
    expect(d.sg.some((l) => l.category === 'offTee')).toBe(false)
    expect(d.practice).toMatch(/^Lag putting/)
  })
  it('sets no target for a round that wasn\u2019t finished', () => {
    expect(debriefRound({ holes, scores: scores.slice(0, 5), courseStrokes: 12 }).target).toBeUndefined()
  })
})
