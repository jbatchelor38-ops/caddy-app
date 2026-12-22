import { describe, expect, it } from 'vitest'
import { starHillCourse } from '../data/starHill'
import {
  adjustedGross,
  courseHandicap,
  differential,
  expectedNineDifferential,
  handicapIndex,
  roundRating,
  strokesPerHole,
} from '../domain/handicap'
import type { ScoreRecord } from '../domain/handicap'
import { expectedPutts, expectedStrokes, holeStrokesGained, summarizeSG } from '../domain/strokesGained'
import type { Hole, HoleScore, Round } from '../domain/types'
import { upDownResult } from '../domain/scoring'
import { defaults, sanitize } from '../state/data'
import { tracking } from '../state/tracking'

const course = starHillCourse()
const rating = (nineOrder: number[], tee: string) => roundRating(course, { nineOrder, tee })!

describe('Star Hill ratings', () => {
  it('add back up to the published 18-hole ratings for every pairing', () => {
    // Lakes 0, Pines 1, Sands 2. Values from the GolfPass listings.
    const published: [number[], string, number, number][] = [
      [[0, 1], 'Blue', 71.5, 128], [[2, 0], 'Blue', 71.5, 126], [[1, 2], 'Blue', 70.6, 123],
      [[0, 1], 'White', 69.8, 123], [[2, 0], 'White', 69.6, 117], [[1, 2], 'White', 69.1, 120],
      [[0, 1], 'Gold', 65.6, 110], [[2, 0], 'Gold', 65.8, 109], [[1, 2], 'Gold', 65.2, 108],
      [[0, 1], 'Red', 62.9, 100], [[2, 0], 'Red', 62.8, 100], [[1, 2], 'Red', 61.7, 98],
    ]
    for (const [order, tee, cr, slope] of published) {
      expect(rating(order, tee)).toEqual({ rating: cr, slope, par: 72 })
      // Either nine first gives the same.
      expect(rating(order.slice().reverse(), tee)).toEqual({ rating: cr, slope, par: 72 })
    }
  })

  it('are filled in on a save from before handicaps, and kept on one that has them', () => {
    const old = starHillCourse()
    old.nines = old.nines.map(({ ratings: _r, ...n }) => n)
    old.nines[0].holes[0] = { ...old.nines[0].holes[0], green: { middle: [-77.059, 34.701] } }
    const c = sanitize({ courses: [old] }).data.courses[0]
    expect(c.nines[0].ratings?.White).toEqual({ rating: 35.15, slope: 120 })
    expect(c.nines[0].holes[0].green.middle).toEqual([-77.059, 34.701])

    const edited = starHillCourse()
    edited.nines[0].ratings = { White: { rating: 35.5, slope: 125 } }
    expect(sanitize({ courses: [edited] }).data.courses[0].nines[0].ratings).toEqual({ White: { rating: 35.5, slope: 125 } })
  })

  it('keeps ratings the golfer cleared, instead of putting the defaults back', () => {
    const cleared = starHillCourse()
    cleared.nines[0].ratings = {}
    expect(sanitize({ courses: [cleared] }).data.courses[0].nines[0].ratings).toEqual({})
  })

  it('checks saved scores without losing good ones', () => {
    const round = {
      id: 'r', courseId: course.id, courseName: 'Star Hill', nineOrder: [0, 1, 99], tee: 'White', startedAt: 1, current: 0,
      scores: [{ strokes: 5, putts: 2, firstPutt: 15, fairway: 'left', note: 'kept' }, { strokes: 4, putts: 9, firstPutt: 'abc', upDown: 'yes' }, null],
    }
    const r = sanitize({ rounds: [round] }).data.rounds[0]
    expect(r.nineOrder).toEqual([0, 1])
    expect(r.scores[0]).toEqual({ strokes: 5, putts: 2, firstPutt: 15, fairway: 'left', note: 'kept' })
    expect(r.scores[1]).toEqual({ strokes: 4 })
    expect(r.scores[2]).toEqual({})
  })

  it('drops ratings that make no sense', () => {
    const bad = starHillCourse()
    bad.nines[0].ratings = { White: { rating: 3515, slope: 120 }, Blue: { rating: 36, slope: 0 }, Gold: { rating: 33, slope: 111 } }
    expect(sanitize({ courses: [bad] }).data.courses[0].nines[0].ratings).toEqual({ Gold: { rating: 33, slope: 111 } })
  })
})

describe('handicap (World Handicap System)', () => {
  const lp = rating([0, 1], 'White')
  const holes18 = [...course.nines[0].holes, ...course.nines[1].holes]

  it('works out course handicap and where the strokes fall', () => {
    // 20.0 x 123/113 + (69.8 - 72) = 19.57
    expect(courseHandicap(20, lp, 18)).toBe(20)
    const per = strokesPerHole(holes18, 20)
    expect(per.reduce((a, b) => a + b, 0)).toBe(20)
    // The two hardest holes (index 1 and 2) get two.
    expect(per[2]).toBe(2) // Lakes 3, index 1
    expect(per[16]).toBe(2) // Pines 8, index 2
    expect(per[17]).toBe(1)
  })

  it('caps each hole at net double bogey, or par + 5 with no index', () => {
    const scores: HoleScore[] = holes18.map((h) => ({ strokes: h.par + 1 }))
    scores[0] = { strokes: 12 } // par 4, so the others are 17 bogeys
    // 17 bogeys, and the 12 counts as 9 (par 4 + 5).
    expect(adjustedGross(holes18, scores, undefined).ags).toBe(68 + 17 + 9)
    // With 18 strokes, hole 1 (index 7) gets one: max 4 + 2 + 1 = 7.
    expect(adjustedGross(holes18, scores, 18).ags).toBe(68 + 17 + 7)
  })

  it('counts an unplayed hole as net par', () => {
    const scores: HoleScore[] = holes18.map((h) => ({ strokes: h.par }))
    scores[2] = {}
    const r = adjustedGross(holes18, scores, 18)
    expect(r).toEqual({ ags: 73, played: 17 })
  })

  it('works out a differential', () => {
    expect(differential(90, lp)).toBe(18.6)
  })

  it('turns 9 holes into 18 with the expected score (USGA example)', () => {
    // Index 14.0, 9-hole differential 7.2 makes 15.7.
    expect(expectedNineDifferential(14)).toBe(8.5)
  })

  const rec = (i: number, d: number): ScoreRecord => ({ id: `r${i}`, at: i * 7 * 86400000, differential: d, source: '18birdies', label: '' })

  it('uses the lowest with an adjustment for the first few scores', () => {
    expect(handicapIndex([rec(1, 25), rec(2, 20)]).index).toBeUndefined()
    expect(handicapIndex([rec(1, 25), rec(2, 20), rec(3, 22)]).index).toBe(18)
    expect(handicapIndex([1, 2, 3, 4, 5, 6].map((i) => rec(i, 20 + i))).index).toBe(20.5) // (21 + 22) / 2 - 1
  })

  it('averages the best 8 of the last 20', () => {
    const r = handicapIndex(Array.from({ length: 25 }, (_, i) => rec(i, 30 - (i % 10))))
    // Last 20 hold each of 21..30 twice: best 8 are 21, 21, 22, 22, 23, 23, 24, 24.
    expect(r.index).toBe(22.5)
    expect(r.recent).toHaveLength(20)
    expect(r.recent.filter((l) => l.counts)).toHaveLength(8)
  })

  it('takes a stroke or two off for an exceptional score', () => {
    const base = Array.from({ length: 20 }, (_, i) => rec(i, 20))
    expect(handicapIndex(base).index).toBe(20)
    // 8 below the index: the last 20 all drop by one. Best 8: 11 and seven 19s.
    const r = handicapIndex([...base, rec(21, 12)])
    expect(r.index).toBe(18)
    expect(r.recent[0].differential).toBe(11)
  })

  it('slows the index climbing more than 3 over its low in the last year', () => {
    const good = Array.from({ length: 20 }, (_, i) => rec(i, 10))
    const bad = Array.from({ length: 20 }, (_, i) => rec(20 + i, 30))
    // Uncapped it would be 30; low is 10, so 10 + 5 at most.
    expect(handicapIndex([...good, ...bad]).index).toBe(15)
  })

  it('scores app rounds on rated tees, and holds 9-hole rounds until there is an index', () => {
    const d = defaults()
    const round = (id: string, nineOrder: number[], at: number): Round => ({
      id, courseId: course.id, courseName: 'Star Hill', nineOrder, tee: 'White', startedAt: at, finishedAt: at + 1, current: 0,
      scores: nineOrder.flatMap((n) => course.nines[n].holes).map((h, i) => ({ strokes: h.par + (i % 2) })),
    })
    d.rounds = [round('a', [0, 1], 1), round('b', [0], 2), round('c', [2, 0], 3), round('d', [1, 2], 4)]
    const t = tracking(d)
    // The nine waited for an index, then got the expected other nine added.
    expect(t.handicap.ninesWaiting).toBe(0)
    expect(t.handicap.scores).toBe(4)
    expect(t.handicap.recent.find((l) => l.id === 'b')?.holes).toBe(9)
    // 81 on Lakes/Pines White: (81 - 69.8) x 113/123 = 10.3; the others are lower-rated.
    expect(t.handicap.recent.find((l) => l.id === 'a')?.differential).toBe(10.3)
    expect(t.handicap.index).toBe(Math.min(...t.handicap.recent.map((l) => l.differential)) - 1)
    expect(t.nextCourseHandicap?.where).toBe('Pines / Sands from the White tees')
  })

  it('pairs two nines into an 18 before there is an index', () => {
    const d = defaults()
    const nine = (id: string, n: number, at: number): Round => ({
      id, courseId: course.id, courseName: 'Star Hill', nineOrder: [n], tee: 'White', startedAt: at, finishedAt: at + 1, current: 0,
      scores: course.nines[n].holes.map((h) => ({ strokes: h.par + 1 })),
    })
    d.rounds = [nine('a', 0, 1), nine('b', 1, 2), nine('c', 2, 3)]
    const h = tracking(d).handicap
    expect(h.scores).toBe(1)
    expect(h.ninesWaiting).toBe(1)
    // 45 + 45 on Lakes + Pines White: rating 69.8, slope (120 + 126) / 2 = 123.
    expect(h.recent[0]).toMatchObject({ id: 'b', holes: 18, ags: 90, differential: 18.6 })
  })

  it('counts a round kept in both apps once', () => {
    const d = defaults()
    const at = new Date(2026, 5, 1, 9).getTime()
    d.rounds = [{
      id: 'app', courseId: course.id, courseName: 'Star Hill', nineOrder: [0, 1], tee: 'White', startedAt: at, finishedAt: at + 1, current: 0,
      scores: [...course.nines[0].holes, ...course.nines[1].holes].map((h) => ({ strokes: h.par + 1 })),
    }]
    d.history = [{ id: '18birdies:x', source: '18birdies', at: at + 3600000, courseName: 'Star Hill', holeStrokes: [...course.nines[0].holes, ...course.nines[1].holes].map((h) => h.par + 1), strokes: 90, handicap: 18 }]
    expect(tracking(d).handicap.scores).toBe(1)
  })

  it('uses 18Birdies differentials for full imported rounds only', () => {
    const d = defaults()
    const past = (id: string, n: number, hcp?: number) => ({
      id, source: '18birdies' as const, at: 1, courseName: 'X', holeStrokes: Array(n).fill(5), strokes: 5 * n, handicap: hcp,
    })
    d.history = [past('a', 18, 20), past('b', 9, 30), past('c', 18), past('d', 18, 22), past('e', 18, 24)]
    expect(tracking(d).handicap.index).toBe(18)
  })
})

describe('up and down', () => {
  const par4: Hole = { number: 1, par: 4, green: {} }
  it('is worked out from putts except after one putt', () => {
    expect(upDownResult(par4, { strokes: 4, putts: 0 })).toBe(true)
    expect(upDownResult(par4, { strokes: 6, putts: 2, upDown: true })).toBe(false)
    expect(upDownResult(par4, { strokes: 4, putts: 1, upDown: true })).toBe(true)
    expect(upDownResult(par4, { strokes: 4, putts: 1 })).toBeUndefined()
    // Hit the green in regulation: doesn't apply.
    expect(upDownResult(par4, { strokes: 4, putts: 2 })).toBeUndefined()
  })
})

describe('strokes gained', () => {
  const par4: Hole = { number: 1, par: 4, green: {} }
  const par3: Hole = { number: 2, par: 3, green: {} }

  it('uses the tour baseline', () => {
    expect(expectedStrokes('tee', 400)).toBeCloseTo(3.99)
    expect(expectedStrokes('fairway', 150)).toBeCloseTo(2.945)
    expect(expectedPutts(8)).toBeCloseTo(1.5)
  })

  it('splits a par into its parts, and the parts add up to the whole hole', () => {
    const s = { strokes: 4, putts: 2, firstPutt: 30, fairway: 'hit' as const }
    const sg = holeStrokesGained(par4, s, { teeYards: 400, afterTeeYards: 150 })!
    expect(sg.offTee).toBeCloseTo(3.99 - 2.945 - 1)
    expect(sg.approach).toBeCloseTo(2.945 - 1.98 - 1)
    expect(sg.shortGame).toBe(0)
    expect(sg.putting).toBeCloseTo(1.98 - 2)
  })

  it('counts a missed green as a chip and adds up with penalties too', () => {
    const cases: [Hole, HoleScore, number, number | undefined][] = [
      [par4, { strokes: 6, putts: 2, firstPutt: 5, fairway: 'left', penalties: 1 }, 420, 180],
      [par4, { strokes: 5, putts: 1, firstPutt: 5, fairway: 'right' }, 380, 160],
      [par3, { strokes: 4, putts: 1, firstPutt: 8 }, 170, undefined],
      [par3, { strokes: 3, putts: 0 }, 150, undefined],
    ]
    for (const [hole, s, L, d1] of cases) {
      if (!s.strokes) continue
      const sg = holeStrokesGained(hole, s, { teeYards: L, afterTeeYards: d1 })!
      const total = (sg.offTee ?? 0) + sg.approach! + sg.shortGame + sg.putting
      expect(total).toBeCloseTo(expectedStrokes('tee', L) - s.strokes!)
    }
    const chip = holeStrokesGained(par4, cases[1][1], { teeYards: 380, afterTeeYards: 160 })!
    expect(chip.shortGame).toBeCloseTo(expectedStrokes('rough', 20) - expectedPutts(5) - 1)
  })

  it('needs the first putt, and the tee shot for the tee and approach on a par 4', () => {
    expect(holeStrokesGained(par4, { strokes: 4, putts: 2, fairway: 'hit' }, { teeYards: 400, afterTeeYards: 150 })).toBeUndefined()
    const noDrive = holeStrokesGained(par4, { strokes: 5, putts: 2, firstPutt: 5, fairway: 'hit' }, { teeYards: 400 })!
    expect(noDrive.offTee).toBeUndefined()
    expect(noDrive.approach).toBeUndefined()
    expect(noDrive.putting).toBeCloseTo(expectedPutts(5) - 2)
    expect(noDrive.shortGame).toBeCloseTo(expectedStrokes('rough', 20) - expectedPutts(5) - 1)
    expect(holeStrokesGained(par4, { strokes: 4, putts: 2, firstPutt: 5 }, { teeYards: 400, afterTeeYards: 150 })?.offTee).toBeUndefined()
    const p3 = holeStrokesGained(par3, { strokes: 3, putts: 2, firstPutt: 5 }, { teeYards: 160 })!
    expect(p3.offTee).toBeUndefined()
    expect(p3.approach).toBeDefined()
  })

  it('waits for a round of holes per part, then scales to a round and names the weakest', () => {
    const long = { long: true, offTee: -0.1, approach: -0.3, shortGame: -0.05, putting: -0.1 }
    const p3 = { long: false, approach: -0.3, shortGame: -0.05, putting: -0.1 }
    expect(summarizeSG(Array(13).fill(long)).perRound).toEqual({})
    const s = summarizeSG([...Array(8).fill(p3), ...Array(28).fill(long)], 20)
    expect(s.perRound).toEqual({ offTee: -1.4, approach: -5.4, shortGame: -0.9, putting: -1.8 })
    // A typical 20 loses about 25.1 in all: 7.0, 10.0, 4.3 and 3.8. Gaps are to the half stroke.
    expect(s.vsLevel).toEqual({ offTee: 5.5, approach: 4.5, shortGame: 3.5, putting: 2 })
    expect(s.weakest).toBe('putting')
    // Without a handicap there's nothing to compare with.
    expect(summarizeSG([...Array(8).fill(p3), ...Array(28).fill(long)]).weakest).toBeUndefined()
    // Approach needs par 4s and 5s too, not only par-3 tee shots.
    expect(summarizeSG(Array(18).fill(p3)).perRound.approach).toBeUndefined()
    const putts = summarizeSG(Array(18).fill({ long: false, shortGame: 0, putting: -0.1 }))
    expect(putts.perRound).toEqual({ shortGame: 0, putting: -1.8 })
    expect(putts.holes.offTee).toBe(0)
  })
})

describe('score that lowers the index', () => {
  it('is the highest score whose differential beats the one it pushes into the best 8', async () => {
    const { scoreToLower: lower, handicapIndex: hi } = await import('../domain/handicap')
    const recs = Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, at: i * 86_400_000, source: '18birdies' as const, label: '', differential: 15 + (i % 10) }))
    const r = { rating: 70, slope: 113, par: 72 }
    const g = lower(recs, r, 21 * 86_400_000)!
    const now = hi(recs).index!
    const after = (gross: number) => hi([...recs, { id: 'n', at: 21 * 86_400_000, source: 'app', label: '', differential: gross - 70 }]).index!
    expect(after(g)).toBeLessThan(now)
    expect(after(g + 1)).toBeGreaterThanOrEqual(now)
    expect(lower([], r, 0)).toBeUndefined()
  })
})
