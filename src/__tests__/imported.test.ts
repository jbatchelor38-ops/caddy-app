import { describe, expect, it } from 'vitest'
import { mergeImport } from '../data/import18birdies'
import { handicapIndex, partialDifferential } from '../domain/handicap'
import type { ScoreRecord } from '../domain/handicap'
import type { Course, HoleScore, PastRound, Round } from '../domain/types'
import { canDeleteCourse, editCourse, putCourseBack, renameTee } from '../state/courseLibrary'
import type { AppData } from '../state/data'
import { defaults, sanitize } from '../state/data'
import { asRound, countedHistory, detailsBack, giveTees, keptTwice, knownRounds, sameTeesToo, setDetails, setSeparate, startDetails, theirPar, toFillIn, usualLayout } from '../state/imported'
import { allRounds, courseAverages, pastToPar } from '../state/stats'
import { tracking } from '../state/tracking'

// Made-up courses and rounds only.
const nine = (name: string, rating = 35, slope = 113) => ({
  name,
  holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: i === 0 ? 3 : i === 8 ? 5 : 4, handicap: i + 1, green: {} })),
  ratings: { White: { rating, slope } },
})
const mk = (id: string, name: string, n: number): Course => ({
  id, name, center: [-100, 40], tees: ['White', 'Red'], updatedAt: 1, source: 'added', nines: ['Oak', 'Elm', 'Ash'].slice(0, n).map((x) => nine(x)),
})
const two = mk('two', 'Millport Links', 2)
const three = mk('three', 'Testville Golf Club', 3)
const DAY = 86_400_000
const t0 = new Date(2026, 4, 1, 9).getTime()
const past = (id: string, over: Partial<PastRound> = {}): PastRound => ({
  id, source: '18birdies', at: t0, courseName: 'Millport Links', holeStrokes: Array(18).fill(5), strokes: 90, toPar: 18, handicap: 20, ...over,
})
const app = (over: Partial<Round> = {}): Round => ({
  id: 'app', courseId: 'two', courseName: 'Millport Links', nineOrder: [0, 1], tee: 'White', startedAt: t0 + 60_000, finishedAt: t0 + 9_000_000, current: 17,
  scores: Array.from({ length: 18 }, () => ({ strokes: 5 })), ...over,
})
const data = (over: Partial<AppData> = {}): AppData => ({ ...defaults(), courses: [two, three], ...over })
const WHITE = { courseId: 'two', nineOrder: [0, 1], tee: 'White' }

describe('the same round in both apps', () => {
  it('counts once when the scores match, even with a typo or two', () => {
    const d = data({ rounds: [app()], history: [past('a', { holeStrokes: [6, 4, ...Array(16).fill(5)] })] })
    expect([...keptTwice(d).keys()]).toEqual(['a'])
    expect(allRounds(d)).toHaveLength(1)
  })
  it('counts both when two different rounds were played that day', () => {
    const d = data({ rounds: [app()], history: [past('a', { holeStrokes: Array.from({ length: 18 }, (_, i) => (i % 3 ? 4 : 5)) })] })
    expect(keptTwice(d).size).toBe(0)
    expect(countedHistory(d)).toHaveLength(1)
  })
  it('can\u2019t compare a nine with an 18, so counts one until told otherwise', () => {
    const d = data({ rounds: [app()], history: [past('a', { holeStrokes: Array(9).fill(5), strokes: 45 })] })
    expect(keptTwice(d).size).toBe(1)
    const apart = setSeparate(d, 'a', true)
    expect(keptTwice(apart).size).toBe(0)
    expect(sanitize(apart).data.history[0].separate).toBe(true)
    expect(setSeparate(apart, 'a', false).history[0]).toEqual(d.history[0])
  })
  it('isn\u2019t imported again under a new id, and neither are its shots', () => {
    const shot = { id: '18birdies:new:0', source: '18birdies' as const, at: t0, roundId: 'new', clubName: '7 Iron', from: [0, 0] as [number, number] }
    const m = mergeImport(data({ history: [past('old')] }), { history: [past('new'), past('later', { at: t0 + DAY })], shots: [shot], unmatchedClubs: [], skipped: 0 })
    expect([m.rounds, m.shots]).toEqual([1, 0])
    expect(m.data.history.map((h) => h.id)).toEqual(['later', 'old'])
  })
})

describe('details on an imported round', () => {
  it('start with only what couldn\u2019t be anything else', () => {
    expect(startDetails(data(), past('a'))).toEqual({ courseId: 'two', nineOrder: [0, 1], tee: undefined })
    expect(startDetails(data(), past('a', { courseName: 'Testville Golf Club' }))).toEqual({ courseId: 'three', nineOrder: undefined, tee: undefined })
    expect(startDetails(data(), past('a', { courseName: 'Unknown course' }))).toEqual({})
    expect(usualLayout(two, past('a', { holeStrokes: Array(9).fill(5) }))).toBeUndefined()
  })
  it('never touch the strokes or 18Birdies\u2019 numbers', () => {
    const h = past('a')
    const d = setDetails(data({ history: [h] }), 'a', { ...WHITE, putts: 33 }, 7)
    const { details, ...rest } = d.history[0]
    expect(rest).toEqual(h)
    expect(details).toEqual({ ...WHITE, putts: 33, addedAt: 7 })
    expect(sanitize(d).data.history[0]).toEqual(d.history[0])
    expect(setDetails(d, 'a', undefined).history[0]).toEqual(h)
    // The file's own putts win.
    expect(setDetails(data({ history: [past('a', { putts: 30 })] }), 'a', { ...WHITE, putts: 33 }).history[0].details?.putts).toBeUndefined()
  })
  it('are refused when incomplete or the wrong length', () => {
    const d = data({ history: [past('a')] })
    expect(setDetails(d, 'a', { courseId: 'two', nineOrder: [0, 1] }).history[0].details).toBeUndefined()
    expect(setDetails(d, 'a', { ...WHITE, nineOrder: [0] }).history[0].details).toBeUndefined()
  })
  it('damaged ones are dropped, not the round', () => {
    const d = data({ history: [{ ...past('a'), details: { courseId: 'two', nineOrder: [0], tee: 'White', addedAt: 1 } }] })
    const [h] = sanitize(d).data.history
    expect(h.id).toBe('a')
    expect(h.details).toBeUndefined()
  })
  it('bring in pars, hole averages and this course\u2019s ratings', () => {
    const d = setDetails(data({ history: [past('a', { toPar: 99 })] }), 'a', WHITE)
    expect(asRound(d, d.history[0])!.scores).toHaveLength(18)
    expect(pastToPar(d, d.history[0])).toBe(18)
    expect(courseAverages(d, 'two')[0]).toMatchObject({ rounds: 1, average: 45 })
    // Two nines rated 35 and slope 113: 90 is 20 over. 18Birdies' own figure would say 12.
    const many = data({ history: [0, 1, 2].map((i) => past(`r${i}`, { at: t0 + i * DAY, handicap: 12 })) })
    expect(tracking(many).handicap.recent.map((l) => l.differential)).toEqual([12, 12, 12])
    const mine = giveTees(many, 'two', 'White')
    expect(tracking(mine).handicap.recent.map((l) => l.differential)).toEqual([20, 20, 20])
    expect(tracking(mine).handicap.recent[0].ags).toBe(90)
  })
  it('keep 18Birdies\u2019 figure on tees with no rating, or a course that\u2019s gone', () => {
    const d = setDetails(data({ history: [past('a')] }), 'a', { ...WHITE, tee: 'Red' })
    expect(tracking(d).handicap.scores).toBe(1)
    const gone = { ...d, courses: [three] }
    expect(asRound(gone, gone.history[0])).toBeUndefined()
    expect(pastToPar(gone, gone.history[0])).toBe(18)
    expect(tracking(gone).handicap.scores).toBe(1)
  })
  it('a copy of an app round stays out of the averages', () => {
    const d = setDetails(data({ rounds: [app()], history: [past('a')] }), 'a', WHITE)
    expect(knownRounds(d).map((r) => r.id)).toEqual(['app'])
  })
  it('18Birdies\u2019 par is only known when every hole was scored', () => {
    expect(theirPar(past('a'))).toBe(72)
    expect(theirPar(past('a', { holeStrokes: [null, ...Array(17).fill(5)] }))).toBeUndefined()
  })
})

describe('giving many rounds the same tees', () => {
  it('fills only what\u2019s blank, and can be undone', () => {
    const d = setDetails(data({ history: [past('a'), past('b', { at: t0 + DAY }), past('c', { courseName: 'Testville Golf Club' })] }), 'a', { ...WHITE, tee: 'Red' }, 1)
    const ids = sameTeesToo(d, 'two').map((h) => h.id)
    expect(ids).toEqual(['b'])
    const all = giveTees(d, 'two', 'White')
    expect(all.history.map((h) => h.details?.tee)).toEqual(['Red', 'White', undefined])
    expect(detailsBack(d, ids)(all)).toEqual(d)
  })
  it('isn\u2019t offered at a club with three nines', () => {
    expect(sameTeesToo(data({ history: [past('c', { courseName: 'Testville Golf Club' })] }), 'three')).toEqual([])
  })
  it('the list to fill in starts with the course played most', () => {
    const d = data({ history: [past('x', { courseName: 'Testville Golf Club', at: t0 + 9 * DAY }), past('a'), past('b', { at: t0 + DAY })] })
    expect(toFillIn(d).map((h) => h.id)).toEqual(['b', 'a', 'x'])
  })
})

describe('course changes and imported rounds', () => {
  const d = setDetails(data({ history: [past('a')] }), 'a', WHITE, 1)
  it('keep the card the round was played on, and undo puts it back', () => {
    const next = editCourse(d, 'two', (c) => ({ ...c, nines: c.nines.map((n) => ({ ...n, holes: n.holes.map((h) => ({ ...h, par: 5 })) })) }))
    expect(pastToPar(next, next.history[0])).toBe(18)
    expect(putCourseBack(d, 'two')(next).history).toEqual(d.history)
  })
  it('follow a renamed tee, and keep the course from being deleted', () => {
    expect(renameTee(d, 'two', 'White', 'Silver').history[0].details?.tee).toBe('Silver')
    expect(canDeleteCourse(d, two)).toBe(false)
    expect(canDeleteCourse(data({ history: [past('a')] }), two)).toBe(true)
  })
})

describe('rounds cut short (2024 rules)', () => {
  const holes = [...two.nines[0].holes, ...two.nines[1].holes]
  const rating = { rating: 72, slope: 113, par: 72 }
  const half = { rating: 36, slope: 113, par: 36 }
  const scores = (n: number, from = 0): HoleScore[] => holes.map((h, i) => (i >= from && i < from + n ? { strokes: h.par + 1 } : {}))
  const prior: ScoreRecord[] = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, at: i, differential: 18, source: '18birdies', label: '' }))
  const rec = (s: HoleScore[]): ScoreRecord => ({ id: 'r', at: 99, source: 'app', label: '', round: { holes, scores: s, rating, nines: [half, half] } })

  it('add the expected score for the holes not played', () => {
    // 14 holes (par 55) at one over: 14, plus 4 holes at (18 x 0.52 + 1.2) / 9 = 1.173 each.
    expect(partialDifferential(holes, scores(14), rating, 18)).toEqual({ ags: 69, differential: 18.7 })
    expect(handicapIndex([...prior, rec(scores(14))]).recent[0]).toMatchObject({ played: 14, holes: 18, differential: 18.7 })
  })
  it('need a finished nine', () => {
    expect(handicapIndex([...prior, rec(scores(8))])).toMatchObject({ tooShort: 1, scores: 5 })
    // 12 holes, but neither nine finished.
    expect(handicapIndex([...prior, rec(scores(12, 3))])).toMatchObject({ tooShort: 1, scores: 5 })
  })
  it('count the finished nine alone when that\u2019s all there was', () => {
    expect(handicapIndex([...prior, rec(scores(9, 9))]).recent[0]).toMatchObject({ holes: 9, ags: 45 })
  })
  it('wait as a nine before there\u2019s an index', () => {
    expect(handicapIndex([rec(scores(14))])).toMatchObject({ scores: 0, ninesWaiting: 1, tooShort: 0 })
  })
})
