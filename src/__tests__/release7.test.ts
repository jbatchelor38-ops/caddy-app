import { describe, expect, it } from 'vitest'
import type { LogEntry } from '../domain/caddyLog'
import { debriefRound } from '../domain/debrief'
import { roundTip } from '../domain/mental'
import { GAMES } from '../domain/practiceGames'
import type { PracticeScore } from '../domain/practiceGames'
import { practiceHistory, practiceLinks, weekStart, weeklyChallenge } from '../domain/practiceWeek'
import { adviceTaken, replayRound, shotConditions, shotResult } from '../domain/replay'
import { clubsToWatch } from '../domain/profile'
import type { Weather } from '../domain/playsLike'
import { clubStats } from '../domain/learning'
import type { Club, Hole, HoleScore, LngLat, Round, Shot } from '../domain/types'
import { defaults, sanitize } from '../state/data'
import { logShot } from '../state/game'

const at = (y: number, side = 0): LngLat => [-77 + (side * 0.9144) / (111195 * Math.cos((34.6 * Math.PI) / 180)), 34.6 + (y * 0.9144) / 111195]
const hole = (number: number, par = 4): Hole => ({ number, par, handicap: number, yards: { White: 400 }, tee: at(0), green: { middle: at(400) }, hazards: [] }) as unknown as Hole
const shot = (id: string, from: LngLat, to: LngLat | undefined, x: Partial<Shot> = {}): Shot =>
  ({ id, source: 'app', at: Number(id.replace(/\D/g, '')) || 1, roundId: 'r', hole: 1, clubName: '7 Iron', clubId: 'i7', from, ...(to ? { to } : {}), ...x }) as Shot
const note = (id: string, x: Partial<LogEntry>): LogEntry => ({ id, at: 1, hole: 1, roundId: 'r', kind: 'shot', tags: [], ...x }) as unknown as LogEntry
const fmt = (y: number) => `${Math.round(y)} yd`
const DAY = 86_400_000

describe('round replay', () => {
  const one = (shots: Shot[], score: HoleScore = {}, log: LogEntry[] = []) => replayRound({ holes: [hole(1)], scores: [score], shots, log })[0]

  it('measures each shot and what it left', () => {
    const h = one([shot('s2', at(230), at(390)), shot('s1', at(0), at(230))], { strokes: 4, putts: 2 })
    expect(h.shots.map((s) => [s.n, Math.round(s.yards!), Math.round(s.left!)])).toEqual([[1, 230, 170], [2, 160, 10]])
    expect(h.missing).toBeUndefined()
    expect(h.shots.some((s) => s.gapBefore)).toBe(false)
  })
  it('says what is missing instead of filling it in', () => {
    const h = one([shot('s1', at(0), at(200)), shot('s2', at(300), undefined)], { strokes: 6, putts: 2 })
    expect(h.shots[1].gapBefore).toBe(true)
    expect(h.shots[1].yards).toBeUndefined()
    expect(shotResult(h.shots[1], fmt)).toBe("Finish wasn't marked")
    expect(h.missing).toBe("2 more strokes before the putts weren't tracked. Where one shot finished wasn't marked.")
    expect(one([]).missing).toBe('No shots were tracked on this hole.')
  })
  it('keeps a round whose score has no putts honest', () => {
    expect(one([shot('s1', at(0), at(200))], { strokes: 5 }).missing).toBe('1 of 5 strokes were tracked.')
  })
  it('reads the miss against the aim', () => {
    const h = one([shot('s1', at(0), at(150, 10), { aim: at(160), aimYards: 160 }), shot('s2', at(150, 10), at(180, 10), { excluded: true })])
    expect(shotResult(h.shots[0], fmt)).toMatch(/^10 yd right and 1\d yd short of your aim$/)
    expect(shotResult(h.shots[1], fmt)).toBe('Mishit')
  })
  it('gives only the conditions that were recorded', () => {
    expect(shotConditions(shot('s1', at(0), at(150)), fmt)).toEqual([])
    const s = shot('s1', at(0), at(150), { wind: { mph: 12, from: 0 }, tempF: 61, aimYards: 150, playsLike: 165 } as Partial<Shot>)
    expect(shotConditions(s, fmt)).toEqual(['150 yd played like 165 yd', 'Wind 12 mph into you', '61\u00b0F'])
    expect(adviceTaken(s)).toBeUndefined()
    expect(adviceTaken({ ...s, advised: '6 Iron' })).toEqual({ club: '6 Iron', taken: false })
    expect(adviceTaken({ ...s, advised: '7 iron ' })?.taken).toBe(true)
  })
  it('puts notes with their shot, and the rest with the hole', () => {
    const h = one([shot('s1', at(0), at(200))], {}, [note('a', { shotId: 's1' }), note('b', {}), note('c', { hole: 2 })])
    expect(h.shots[0].notes.map((n) => n.id)).toEqual(['a'])
    expect(h.notes.map((n) => n.id)).toEqual(['b'])
  })
})

describe('debrief additions', () => {
  const holes = Array.from({ length: 9 }, (_, i) => hole(i + 1))
  it('finds good news only in what was entered', () => {
    const plain = debriefRound({ holes, scores: holes.map(() => ({ strokes: 6 })), courseStrokes: 9 })
    expect(plain.well).toEqual([])
    expect(plain.shots).toEqual([])
    const good = debriefRound({ holes, scores: holes.map(() => ({ strokes: 5, putts: 2 })), courseStrokes: 10 })
    expect(good.well).toEqual(['You beat your net par by 1.', 'No three-putts in 9 holes.'])
  })
  it('counts strikes and club choice from enough tracked shots', () => {
    const shots = Array.from({ length: 6 }, (_, i) => shot(`s${i + 1}`, at(0), at(150), { advised: i < 4 ? '7 Iron' : '6 Iron', ...(i < 2 ? { excluded: true } : {}) }))
    const scores = holes.map(() => ({ strokes: 5 }))
    const d = debriefRound({ holes, scores, shots, log: [note('n', { shotId: 's6', tags: ['water'] })] })
    expect(d.shots[0]).toBe('Strikes: 2 of 6 tracked shots were mishits, 2 of them with your 7 Iron.')
    expect(d.shots[1]).toBe("Club choice: you took the caddy's club on 4 of 6 tracked shots, and 2 of those were clean.")
    expect(d.shots[2]).toBe('Hole 1: the caddy had 6 Iron, you hit 7 Iron, and your note says water.')
    expect(debriefRound({ holes, scores, shots: shots.slice(0, 4) }).shots).toEqual([])
  })
})

describe('practice weeks', () => {
  const wed = new Date(2026, 5, 17, 15).getTime()
  const score = (gameId: string, s: number, t: number): PracticeScore => ({ id: `${gameId}${t}`, gameId, score: s, at: t }) as PracticeScore
  it('starts on Monday', () => {
    expect(new Date(weekStart(wed)).getDay()).toBe(1)
    expect(weekStart(weekStart(wed))).toBe(weekStart(wed))
    expect(weekStart(new Date(2026, 5, 21, 23, 59).getTime())).toBe(weekStart(wed))
  })
  it('holds the target all week and moves with the level', () => {
    const c = weeklyChallenge({ focus: ['putting'], scores: [], now: wed })
    expect(c.from).toBe('level')
    const before = [1, 2, 3].map((n) => score(c.game.id, 3, weekStart(wed) - n * DAY))
    const a = weeklyChallenge({ focus: ['putting'], scores: before, now: wed })
    expect([a.game.id, a.target, a.done]).toEqual([c.game.id, 4, false])
    const b = weeklyChallenge({ focus: ['putting'], scores: [...before, score(c.game.id, c.game.max, wed - 1000)], now: wed })
    expect([b.target, b.done, b.tries]).toEqual([4, true, 1])
    expect(weeklyChallenge({ focus: ['putting'], scores: before, level: 'harder', now: wed }).target).toBeGreaterThan(4)
    expect(weeklyChallenge({ focus: ['putting'], scores: before, level: 'easier', now: wed }).target).toBeLessThan(4)
  })
  it('counts weeks in a row across a clock change', () => {
    const now = new Date(2026, 2, 18, 12).getTime()
    const h = practiceHistory([0, 7, 14, 28].map((d) => score(GAMES[0].id, 3, now - d * DAY)), now)
    expect(h.streak).toBe(3)
    expect(h.days.length).toBe(4)
    expect(practiceHistory([], now)).toEqual({ recentDays: 0, streak: 0, days: [], trends: [] })
  })
  it('compares first and last scores only with six of them', () => {
    const g = GAMES[0].id
    const s = [1, 2, 3, 4, 5, 6].map((n) => score(g, n, wed - (10 - n) * DAY))
    expect(practiceHistory(s.slice(1), wed).trends).toEqual([])
    expect(practiceHistory(s, wed).trends[0]).toMatchObject({ first: 2, last: 5 })
  })
  it('compares rounds before and after only with three of each', () => {
    const g = GAMES.find((x) => x.area === 'putting')!.id
    const s = [0, 1, 2].map((n) => score(g, 3, wed + n * DAY))
    const r = (d: number, hits: number) => ({ at: wed + d * DAY, hits, of: 18 })
    expect(practiceLinks(s, { putting: [r(-3, 4), r(-2, 4), r(1, 2), r(2, 2), r(3, 2)] })).toEqual([])
    const [l] = practiceLinks(s, { putting: [r(-4, 4), r(-3, 4), r(-2, 4), r(1, 2), r(2, 2), r(3, 2)] })
    expect(l.before.value).toBeCloseTo(4 / 18)
    expect(l.after.value).toBeCloseTo(2 / 18)
  })
})

describe('tips during a round', () => {
  const holes = Array.from({ length: 9 }, (_, i) => hole(i + 1))
  const tip = (scores: HoleScore[], x: Partial<Parameters<typeof roundTip>[0]> = {}) => roundTip({ holes, scores, idx: scores.length, level: 18, tips: 'all', ...x })
  const five: HoleScore = { strokes: 5, putts: 2 }
  it('stays quiet on ordinary holes, when off, and on the first tee', () => {
    expect(tip([])).toBeUndefined()
    expect(tip([{ strokes: 6, putts: 2 }])).toBeUndefined()
    expect(tip([{ strokes: 9, putts: 2 }], { tips: 'off' })).toBeUndefined()
  })
  it('sees three penalties in five holes', () => {
    const p: HoleScore = { strokes: 6, putts: 2, penalties: 1 }
    expect(tip([p, five, p, five, p])?.reason).toBe('penalties')
    expect(tip([p, five, p, five, p], { tips: 'few' })?.reason).toBe('penalties')
  })
  it('sees the same miss three drives in a row', () => {
    const l: HoleScore = { strokes: 6, putts: 2, fairway: 'left' }
    expect(tip([l, l, l])?.reason).toBe('driverMiss')
    expect(tip([l, l, l], { tips: 'few' })).toBeUndefined()
    expect(tip([l, { ...l, fairway: 'hit' }, l])).toBeUndefined()
  })
  it('praises a run of three once', () => {
    expect(tip([five, five, five])?.reason).toBe('goodRun')
    expect(tip([five, five, five, five])).toBeUndefined()
    expect(tip([five, five, five], { level: undefined })).toBeUndefined()
  })
})

describe('saved fields and clubs to watch', () => {
  it('keeps good new fields and drops broken ones', () => {
    const d = defaults()
    const ok = shot('s1', at(0), at(150), { advised: '6 Iron', wind: { mph: 9, from: 40 }, tempF: 58 })
    const bad = { ...ok, id: 's2', advised: 5, wind: { mph: 'x', from: 40 }, tempF: 900 }
    const r = sanitize({ ...d, shots: [ok, bad], settings: { ...d.settings, coachTips: 'few', practiceLevel: 'silly' } }).data
    expect(r.shots[0]).toMatchObject({ advised: '6 Iron', wind: { mph: 9, from: 40 }, tempF: 58 })
    expect(r.shots).toHaveLength(2)
    for (const k of ['advised', 'wind', 'tempF']) expect(r.shots[1]).not.toHaveProperty(k)
    expect(r.settings.coachTips).toBe('few')
    expect(r.settings.practiceLevel).toBeUndefined()
  })
  it('names a club with a lot of mishits, and nothing without shots', () => {
    const bag = [{ id: 'i7', name: '7 Iron', carry: 150, enabled: true }] as Club[]
    const shots = Array.from({ length: 12 }, (_, i) => shot(`s${i + 1}`, at(0), at(i < 6 ? 70 : 155), i < 6 ? { excluded: true } : {}))
    expect(clubsToWatch([], bag, [], fmt)).toEqual([])
    expect(clubsToWatch(shots, bag, clubStats(shots, bag), fmt)[0]?.why).toBe('6 of your last 12 were mishits')
  })
  it('records the wind only from a fresh reading', () => {
    const d = defaults()
    const now = 1_800_000_000_000
    const round = { id: 'r', courseId: 'c', courseName: 'Millport', nineOrder: [0], tee: 'White', startedAt: now, scores: [{}], current: 0 } as Round
    const log = (age: number) => logShot(d, round, { club: d.bag[0], from: at(0), hole: 1, advised: '3 Wood', weather: { at: now - age, windMph: 9.4, windFromDeg: 40.2, tempF: 58 } as Weather }, () => 0, now).shots.at(-1)!
    expect(log(5 * 60_000)).toMatchObject({ advised: '3 Wood', wind: { mph: 9, from: 40 }, tempF: 58 })
    const old = log(2 * 3_600_000)
    expect(old.advised).toBe('3 Wood')
    expect(old).not.toHaveProperty('wind')
  })
})
