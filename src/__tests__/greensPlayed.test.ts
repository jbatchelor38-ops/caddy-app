import { describe, expect, it } from 'vitest'
import type { Course, GreenResult, PastRound, Round } from '../domain/types'
import { caddyContext } from '../state/caddyContext'
import { defaults } from '../state/data'
import type { AppData } from '../state/data'
import { gameSummary } from '../state/game'
import { greensPlayed } from '../state/greens'

// Every round here is made up for the tests.
const DAY = 86_400_000
const T0 = Date.UTC(2026, 5, 1, 15)
const course: Course = {
  id: 'c1', name: 'Made-up Links', center: [-100, 40], tees: ['White'], updatedAt: 1,
  nines: [{ name: 'Oaks', holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: 4, handicap: i + 1, green: {} })) }],
}
const round = (n: number, taps: (GreenResult | undefined)[], over: Partial<Round> = {}): Round => ({
  id: `r${n}`, courseId: 'c1', courseName: course.name, nineOrder: [0], tee: 'White', startedAt: T0 + n * DAY, finishedAt: T0 + n * DAY + 1, current: 8,
  scores: Array.from({ length: 9 }, (_, i) => ({ strokes: 6, putts: 2, ...(taps[i] ? { green: taps[i] } : {}) })), ...over,
})
const past = (n: number): PastRound => ({
  id: `p${n}`, source: '18birdies', at: T0 + n * DAY, courseName: course.name, holeStrokes: Array(9).fill(6), strokes: 54,
  greens: { hit: 1, left: 1, right: 0, short: 4, long: 1, tracked: 9 },
})
const data = (over: Partial<AppData>): AppData => ({ ...defaults(), courses: [course], ...over })
const S = 'short' as const

describe('greens tapped in the app', () => {
  it('teach the caddy which way you miss', () => {
    const rounds = [round(1, [S, S, S, S, S, 'long', 'hit', 'noChance']), round(2, [S, S, S, S, S, 'long'])]
    const d = data({ rounds })
    expect(greensPlayed(d)).toEqual({ hit: 1, left: 0, right: 0, short: 10, long: 2, tracked: 18 })
    expect(caddyContext(d).greens.depth).toBe('short')
    expect(gameSummary(d).insights.map((i) => i.title)).toContain('You miss greens short more than long')
  })
  it('need a clear pattern first', () => {
    expect(caddyContext(data({ rounds: [round(1, [S, S, S, S, S])] })).greens.depth).toBeUndefined()
  })
  it('give no direction for No Chance or a hole you didn\u2019t tap', () => {
    const d = data({ rounds: [1, 2, 3].map((n) => round(n, Array(5).fill('noChance'))) })
    expect(greensPlayed(d)).toMatchObject({ hit: 0, short: 0, long: 0, tracked: 27 })
  })
  it('wait until the round is finished', () => {
    expect(greensPlayed(data({ rounds: [round(1, [S, S], { finishedAt: undefined })] })).tracked).toBe(0)
  })
  it('add to imported rounds', () => {
    expect(greensPlayed(data({ rounds: [round(1, [S, 'long'])], history: [past(5)] }))).toMatchObject({ short: 5, long: 2, left: 1, tracked: 18 })
  })
  it('count a round kept in both apps once', () => {
    // Tapped here: this copy's directions. Not tapped: the other copy's.
    expect(greensPlayed(data({ rounds: [round(1, [S])], history: [past(1)] }))).toMatchObject({ hit: 0, short: 1, long: 0, tracked: 9 })
    expect(greensPlayed(data({ rounds: [round(1, [])], history: [past(1)] }))).toMatchObject({ hit: 0, short: 4, long: 1, left: 1, tracked: 9 })
  })
  it('trust only taps where the pars are stand-ins', () => {
    const d = data({ courses: [{ ...course, parsUnchecked: true }], rounds: [round(1, [S, S])] })
    expect(greensPlayed(d)).toMatchObject({ short: 2, tracked: 2 })
  })
})
