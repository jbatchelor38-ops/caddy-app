import { describe, expect, it } from 'vitest'
import { starHillCourse } from '../data/starHill'
import { byYear, niceTicks, recentChange, rollingAverage } from '../domain/trends'
import type { PastRound } from '../domain/types'
import { defaults } from '../state/data'
import { allRounds, courseAverages, rollingRate, full18, ninePoints, puttPoints, scorePoints, strokesTable } from '../state/stats'

const day = 86_400_000
const pts = (vals: number[]) => vals.map((value, i) => ({ at: i * day, value }))

describe('trends', () => {
  it('rolling average starts once there are n rounds, in date order', () => {
    const shuffled = [{ at: 3 * day, value: 90 }, { at: 0, value: 80 }, { at: day, value: 84 }, { at: 2 * day, value: 86 }]
    expect(rollingAverage(shuffled, 3)).toEqual([
      { at: 2 * day, value: 83.3 },
      { at: 3 * day, value: 86.7 },
    ])
    expect(rollingAverage(pts([80]), 3)).toEqual([])
  })

  it('sums each year, newest first', () => {
    const a = new Date(2025, 5, 1).getTime()
    const b = new Date(2026, 5, 1).getTime()
    expect(byYear([{ at: a, value: 90 }, { at: a, value: 86 }, { at: b, value: 84 }])).toEqual([
      { year: 2026, rounds: 1, average: 84, best: 84 },
      { year: 2025, rounds: 2, average: 88, best: 86 },
    ])
  })

  it('picks round axis ticks that cover the range', () => {
    expect(niceTicks(78, 97)).toEqual([75, 80, 85, 90, 95, 100])
    expect(niceTicks(30, 30)).toEqual([29, 29.5, 30, 30.5, 31])
    expect(niceTicks(NaN, 3)).toEqual([])
    // A damaged save with absurd numbers draws no axis instead of hanging.
    expect(niceTicks(1e20, 1e20)).toEqual([])
    expect(niceTicks(1e16, 1e16 + 2)).toEqual([])
    const t = niceTicks(12.3, 24.8)
    expect(t[0]).toBeLessThanOrEqual(12.3)
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(24.8)
  })

  it('compares the last n rounds with the n before them', () => {
    expect(recentChange(pts([90, 92, 86, 84]), 2)).toBe(-6)
    expect(recentChange(pts([90, 92, 86]), 2)).toBeUndefined()
  })
})

const past = (over: Partial<PastRound>): PastRound => ({
  id: '18birdies:x',
  source: '18birdies',
  at: 0,
  courseName: 'Star Hill',
  holeStrokes: Array(18).fill(5),
  strokes: 90,
  ...over,
})

describe('round stats', () => {
  it('keep full rounds only for score charts, and drop putts that cover part of a round', () => {
    const d = defaults()
    d.history = [
      past({ id: 'a', at: 2 * day, putts: 34 }),
      past({ id: 'b', at: day, putts: 12 }),
      past({ id: 'c', at: 3 * day, holeStrokes: Array(9).fill(5), strokes: 45, putts: 16 }),
      past({ id: 'd', at: 4 * day, holeStrokes: [...Array(17).fill(5), null], strokes: 85 }),
    ]
    const rs = allRounds(d)
    expect(rs.map((r) => r.id)).toEqual(['b', 'a', 'c', 'd'])
    expect(rs.find((r) => r.id === 'b')!.putts).toBeUndefined()
    expect(rs.find((r) => r.id === 'c')!.putts).toBe(16)
    expect(full18(rs).map((r) => r.id)).toEqual(['b', 'a'])
    expect(scorePoints(rs).map((p) => [p.at, p.value])).toEqual([[day, 90], [2 * day, 90]])
    expect(ninePoints(rs).map((p) => p.value)).toEqual([45])
    expect(puttPoints(rs)).toEqual([{ at: 2 * day, value: 34 }])
  })

  it('count a round kept in both apps once, the app copy', () => {
    const d = defaults()
    d.courses = [starHillCourse()]
    const holes = d.courses[0].nines[0].holes.concat(d.courses[0].nines[1].holes)
    const at = new Date(2026, 5, 1, 9).getTime()
    d.rounds = [{ id: 'r', courseId: d.courses[0].id, courseName: 'Star Hill', nineOrder: [0, 1], tee: 'White', startedAt: at, finishedAt: at + 1, current: 0, scores: holes.map((h) => ({ strokes: h.par + 1 })) } as never]
    d.history = [past({ id: 'same', at: at + 3_600_000, holeStrokes: holes.map((h) => h.par + 1) }), past({ id: 'other', at: at + 2 * day })]
    expect(allRounds(d).map((r) => [r.id, r.source])).toEqual([['r', 'app'], ['other', '18birdies']])
  })

  it('leave out unfinished app rounds', () => {
    const d = defaults()
    d.courses = [starHillCourse()]
    d.rounds = [{ id: 'r', courseId: d.courses[0].id, courseName: 'Star Hill', nineOrder: [0, 1], tee: 'White', startedAt: 0, scores: [] } as never]
    expect(allRounds(d)).toEqual([])
  })
})

describe('strokes table', () => {
  it('lists every pairing once and every nine, per tee', () => {
    const rows = strokesTable(starHillCourse(), 14)
    expect(rows.map((r) => r.label)).toEqual(['Lakes + Pines', 'Lakes + Sands', 'Pines + Sands', 'Lakes (9 holes)', 'Pines (9 holes)', 'Sands (9 holes)'])
    // Lakes + Pines, White: 69.8 / 123, par 72 → round(14 × 123/113 − 2.2) = 13
    expect(rows[0].strokes.White).toBe(13)
    expect(rows[0].holes).toBe(18)
    expect(rows[3].holes).toBe(9)
    expect(rows[3].strokes.White).toBeTypeOf('number')
  })
})

describe('course averages', () => {
  it('average each nine and hole from finished app rounds, by the nines actually played', () => {
    const d = defaults()
    const c = starHillCourse()
    d.courses = [c]
    const round = (id: string, nineOrder: number[], over: number, finished = true) => ({
      id, courseId: c.id, courseName: 'Star Hill', nineOrder, tee: 'White', startedAt: 0, finishedAt: finished ? 1 : undefined, current: 0,
      scores: nineOrder.flatMap((n) => c.nines[n].holes.map((h) => ({ strokes: h.par + over }))),
    })
    // Pines then Sands: Pines' holes are scores 0-8 of that round.
    d.rounds = [round('a', [0, 1], 1), round('b', [1, 2], 0), round('c', [0, 1], 2, false)] as never
    const [lakes, pines, sands] = courseAverages(d, c.id)
    expect(lakes.rounds).toBe(1)
    expect(lakes.average).toBe(lakes.par + 9)
    expect(pines.rounds).toBe(2)
    expect(pines.average).toBe(pines.par + 4.5)
    expect(pines.best).toBe(pines.par)
    expect(pines.holes[0]).toMatchObject({ played: 2, toPar: 0.5, parOrBetter: 50, doubles: 0 })
    expect(sands.holes[0].toPar).toBe(0)
    expect(courseAverages(d, 'nope')).toEqual([])
  })
})

describe('rolling fairway and green rates', () => {
  it('weight each round by its chances', () => {
    const r = (at: number, hit: number, of: number) => ({ id: `${at}`, at, source: 'app' as const, courseName: '', holes: 18, complete: true, strokes: 90, fairwaysHit: hit, fairwayChances: of })
    // 7 of 14 then 1 of 5: 8 of 19 = 42%, not the 45% an average of 50% and 20% gives.
    expect(rollingRate([r(1, 7, 14), r(2, 1, 5)], 'fairways', 2)).toEqual([{ at: 2, value: 42 }])
    expect(rollingRate([r(1, 7, 14)], 'fairways', 2)).toEqual([])
  })
})
