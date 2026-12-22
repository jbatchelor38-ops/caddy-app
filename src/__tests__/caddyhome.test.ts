import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { practicePlan, typicalStat } from '../domain/practice'
import type { PracticeInput } from '../domain/practice'
import type { Course, MissCounts, PastRound } from '../domain/types'
import { askCaddy, parseQuestion, suggestedQuestions } from '../state/ask'
import { caddyContext } from '../state/caddyContext'
import { defaults } from '../state/data'
import type { AppData } from '../state/data'

// Made-up data only.
const miss = (hit: number, left: number, right: number, short: number, long: number, tracked: number): MissCounts => ({ hit, left, right, short, long, tracked })

function pastRound(i: number, over: Partial<PastRound> = {}): PastRound {
  return {
    id: `fake:${i}`,
    source: '18birdies',
    at: 1_700_000_000_000 + i * 86_400_000,
    courseName: 'Made-up Links',
    holeStrokes: Array(18).fill(5),
    strokes: 96,
    putts: 36,
    fairways: miss(6, 2, 6, 0, 0, 14),
    greens: miss(2, 2, 2, 9, 3, 18),
    handicap: 24,
    ...over,
  }
}

const course: Course = {
  id: 'c1',
  name: 'Made-up Links',
  center: [-100, 40],
  tees: ['Blue', 'White'],
  updatedAt: 1,
  nines: [
    { name: 'Oaks', holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: 4, handicap: i + 1, yards: { White: 350 }, green: {} })) },
    { name: 'Elms', holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: 4, handicap: i + 1, green: {} })) },
  ],
}

function data(over: Partial<AppData> = {}): AppData {
  return { ...defaults(), courses: [course], history: Array.from({ length: 25 }, (_, i) => pastRound(i)), ...over }
}

const base: PracticeInput = { index: 24, rounds: 20, upDownChances: 0, bag: defaultBag(), clubs: [] }

describe('typical stats by handicap', () => {
  it('reads the published levels and flattens past 20', () => {
    expect(typicalStat('puttsPerRound', 10)).toBeCloseTo(31.2)
    expect(typicalStat('girPct', 15)).toBeCloseTo(23)
    expect(typicalStat('girPct', 30)).toBeCloseTo(5)
    expect(typicalStat('fairwayPct', 25)).toBeCloseTo(44.25)
  })
})

describe('practice plan', () => {
  it('puts the biggest loss first and splits an hour by it', () => {
    const p = practicePlan({ ...base, puttsPerRound: 37, girPct: 10, fairwayPct: 44 })
    expect(p.focus[0].area).toBe('putting')
    expect(p.focus[0].why).toContain('37 putts')
    expect(p.focus.reduce((a, f) => a + f.minutes, 0)).toBe(60)
    // Putts alone can't say whether putting or chipping is at fault, so they share.
    expect(p.focus[1].area).toBe('shortGame')
    expect(p.focus.every((f) => f.drills.length >= 2)).toBe(true)
  })
  it('prefers strokes gained when there is enough of it', () => {
    const p = practicePlan({ ...base, puttsPerRound: 40, sgPerRound: { putting: -1.0, approach: -11.7 } })
    expect(p.focus[0].area).toBe('approach')
    // A 19 loses about 24.1 in all by the estimate, 40% of it (9.6) on approaches.
    expect(p.focus[0].strokes).toBe(2.1)
    expect(p.basis).toContain('strokes gained')
  })
  it('adds a carry check when greens are missed short, and wedge gaps', () => {
    const bag = defaultBag().map((c) => (c.name === 'LW' ? { ...c, enabled: false } : c.name === 'SW' ? { ...c, carry: 75 } : c))
    const p = practicePlan({ ...base, puttsPerRound: 33, girPct: 30, fairwayPct: 60, greenDepth: 'short', greenShort: 30, greenLong: 6, bag })
    expect(p.focus.map((f) => f.area)).toEqual(['distance', 'wedges', 'putting'])
    expect(p.focus[2].title).toBe('Putting: keep it sharp')
  })
  it('does not blame putting when you rarely three-putt', () => {
    const p = practicePlan({ ...base, threePuttPct: 8, upDownPct: 15, upDownChances: 40, girPct: 10 })
    expect(p.focus[0].area).toBe('shortGame')
    expect(p.focus.find((f) => f.area === 'putting')?.why).toContain('which is fine')
  })
  it('never lets typical numbers go below something believable', () => {
    expect(typicalStat('girPct', 40)).toBe(3)
    expect(typicalStat('upDownPct', 70)).toBe(15)
  })
  it('asks for rounds when there is no handicap', () => {
    const p = practicePlan({ ...base, index: undefined })
    expect(p.focus.map((f) => f.area)).toEqual([])
    expect(p.basis).toContain('Import')
  })
})

describe('ask your caddy', () => {
  it('works out what is being asked', () => {
    const d = data()
    expect(parseQuestion('What club for 150?', d)).toEqual({ kind: 'club', yards: 150 })
    expect(parseQuestion('how do i play oaks 5', d)).toEqual({ kind: 'hole', courseId: 'c1', nine: 0, hole: 5 })
    expect(parseQuestion('Elms hole 2?', d)).toEqual({ kind: 'hole', courseId: 'c1', nine: 1, hole: 2 })
    expect(parseQuestion('how do I play hole 3', d)).toEqual({ kind: 'whichHole', hole: 3 })
    expect(parseQuestion('What’s my weakest area?', d).kind).toBe('weakest')
    expect(parseQuestion('what should I practice', d).kind).toBe('practice')
    expect(parseQuestion('Where do I miss?', d).kind).toBe('misses')
    expect(parseQuestion('How did my last round go?', d).kind).toBe('lastRound')
    expect(parseQuestion('my distances', d).kind).toBe('distances')
    expect(parseQuestion('banana', d).kind).toBe('help')
  })
  it('picks a club from the bag', () => {
    // Even misses: the club that carries it.
    const even = data({ history: Array.from({ length: 25 }, (_, i) => pastRound(i, { greens: miss(2, 2, 2, 6, 6, 18) })) })
    expect(askCaddy('What club for 145?', even).text).toBe('8 Iron for 145 yd.')
    // Mostly short: a few yards more, with the longer club first.
    const a = askCaddy('What club for 145?', data())
    expect(a.text).toBe('7 Iron or 8 Iron for 145 yd.')
    expect(a.lines?.[0]).toContain('7 Iron carries 155')
    expect(askCaddy('club for 96', even).lines).toContain('That’s 9 yd less than a full GW: smooth it, or choke down an inch.')
  })
  it('answers in meters when the app is in meters', () => {
    const d = data({ settings: { ...defaults().settings, units: 'meters' } })
    expect(askCaddy('club for 133', d).text).toBe('7 Iron or 8 Iron for 133 m.')
  })
  it('names the weakest area from your rounds', () => {
    const a = askCaddy('weakest?', data())
    expect(a.text).toMatch(/^Putting\. You average 36 putts/)
  })
  it('says when a hole is not mapped, with your par there', () => {
    const a = askCaddy('how do I play Oaks 1', data())
    expect(a.text).toContain('Oaks 1: par 4, 350 yd from the White tees.')
    expect(a.text).toContain('isn’t mapped yet')
  })
  it('falls back to the last imported round', () => {
    const a = askCaddy('how did my last round go', data())
    expect(a.text).toMatch(/^96 at Made-up Links/)
    expect(a.lines?.[0]).toBe('36 putts, 6 of 14 fairways, 2 of 18 greens.')
  })
  it('finds your miss pattern from recent rounds only', () => {
    const ctx = caddyContext(data())
    expect(ctx.recentRounds).toBe(20)
    expect(ctx.fairways.tracked).toBe(20 * 14)
    expect(askCaddy('where do I miss', data()).lines?.[0]).toContain('Off the tee you miss right')
  })
  it('answers about one club, the wind, slopes and a good score', () => {
    const d = data()
    expect(parseQuestion('How far does my 7 iron go?', d).kind).toBe('clubDistance')
    expect(parseQuestion('sand wedge distance', d).kind).toBe('clubDistance')
    expect(parseQuestion('do I draw it?', d).kind).toBe('misses')
    expect(askCaddy('how far is my driver', d).text).toBe('Your Driver carries 230 yd in your bag.')
    expect(askCaddy('how much does the wind matter', d).lines?.[0]).toBe('Into a 10 mph wind a 155 yd shot plays like 171 yd: about one more club.')
    expect(parseQuestion('what club for 150 into the wind', d)).toEqual({ kind: 'club', yards: 150 })
    expect(askCaddy('uphill shots?', d).text).toContain('3 feet')
    expect(askCaddy('what is a good score for me', d).text).toBe('A good day at Made-up Links (Oaks / Elms) from the White tees is about 96.')
  })
  it('ignores nines whose names are only symbols, and reads accents', () => {
    const odd = { ...course, id: 'c2', nines: [{ ...course.nines[0], name: '★' }, { ...course.nines[1], name: 'Ríver' }] }
    const d = data({ courses: [odd] })
    expect(parseQuestion('What club for 150?', d)).toEqual({ kind: 'club', yards: 150 })
    expect(parseQuestion('how do I play river 3', d)).toEqual({ kind: 'hole', courseId: 'c2', nine: 1, hole: 3 })
  })
  it('keeps what a chat model could be given free of places, names and dates', () => {
    const d = data({ shots: [{ id: 's1', source: 'app', at: 5, clubName: '7 Iron', from: [-100, 40], to: [-100, 40.001] }] })
    const text = JSON.stringify(caddyContext(d))
    expect(text).not.toMatch(/-100|Made-up Links|fake:|1700000000000|"from"|"to"/)
  })
  it('routes the questions golfers really ask', () => {
    const d = data()
    const k = (q: string) => parseQuestion(q, d).kind
    expect(parseQuestion('What club for 150 today?', d)).toEqual({ kind: 'club', yards: 150 })
    expect(parseQuestion('150y to a back right pin', d)).toEqual({ kind: 'club', yards: 150 })
    expect(parseQuestion('140 m', d)).toEqual({ kind: 'club', yards: 140 })
    expect(k('How many putts from 10 feet?')).toBe('area')
    expect(k('How many holes do I three putt?')).toBe('area')
    expect(k('What is my average score at Oaks?')).toBe('scoring')
    expect(k('How do I stop slicing?')).toBe('misses')
    expect(k('Should I hit driver?')).toBe('area')
    expect(k('How is my chipping?')).toBe('area')
    expect(k('warm up before my round')).toBe('warmup')
    expect(parseQuestion('How do I break 100?', d)).toEqual({ kind: 'breakScore', score: 100 })
    expect(parseQuestion('5th hole', d)).toEqual({ kind: 'whichHole', hole: 5 })
  })
  it('plans how to break a score', () => {
    const a = askCaddy('how do I break 100', data())
    expect(a.lines?.[0]).toBe('To shoot 99 on a par 72, you can bogey every hole and make 9 doubles.')
    expect(a.lines?.[1]).toMatch(/^Take your doubles on the hardest holes: Oaks 1, Elms 1, Oaks 2, Elms 2/)
  })
  it('counts a round kept in both apps once', () => {
    const at = 1_700_000_000_000 + 24 * 86_400_000 + 3_600_000
    const round = { id: 'r1', courseId: 'c1', courseName: 'Made-up Links', nineOrder: [0, 1], tee: 'White', startedAt: at, finishedAt: at + 1, current: 0, scores: Array.from({ length: 18 }, () => ({ strokes: 5, putts: 2 })) }
    const ctx = caddyContext(data({ rounds: [round] }))
    expect(ctx.recentRounds).toBe(20)
    // The newest 19 imported rounds (the same-day copy dropped) plus 18 greens from the app round.
    expect(ctx.greens.tracked).toBe(19 * 18 + 18)
  })
  it('offers a hole from your course among the suggestions', () => {
    expect(suggestedQuestions(data())).toContain('How do I play Oaks 1?')
  })
})
