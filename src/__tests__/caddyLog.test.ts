import { describe, expect, it } from 'vitest'
import { clubLogRead, clubLogTip, guessKind, lastTimeHere, lastTimeLine, logPatterns, MAX_NOTE, whatHappened } from '../domain/caddyLog'
import type { LogEntry, LogTag } from '../domain/caddyLog'
import { bestShot, buildRecap } from '../domain/recap'
import type { Hole, HoleScore, LngLat, Round, Shot } from '../domain/types'
import { offset, yardsBetween } from '../geo/geo'
import { parseQuestion, askCaddy } from '../state/ask'
import { userDataSignature } from '../state/backup'
import { defaults, sanitize } from '../state/data'
import { addLogEntry, addPlayer, deleteRound, logAdvice, recentNames, removeLogEntry, removePlayer, setPlayerScore, whereInRound } from '../state/log'

// Made-up data only: invented names, ids and a field in the middle of nowhere.
const ORIGIN: LngLat = [-100, 40]
let n = 0
function entry(over: Partial<LogEntry> & { tags?: LogTag[] }): LogEntry {
  n++
  return { id: `log${n}`, roundId: 'r1', hole: 1, at: n, kind: 'tee', tags: [], ...over }
}
const fmt = (y: number) => `${Math.round(y)} yd`

describe('Caddy Log words', () => {
  it('says what happened, with how far it went', () => {
    expect(whatHappened(entry({ tags: ['topped', 'left'], yards: 50 }), fmt)).toBe('Topped, left · went 50 yd')
    expect(whatHappened(entry({ tags: [] }), fmt)).toBe('')
  })
})

describe('club habits from the log', () => {
  it('needs a few notes before it says anything', () => {
    const log = [entry({ club: 'Driver', tags: ['topped'] }), entry({ club: 'Driver', tags: ['topped'] })]
    expect(clubLogTip(clubLogRead(log, 'Driver'))).toBeUndefined()
  })
  it('spots mishits with a club', () => {
    const log = ['topped', 'topped', 'fat', 'good', 'left'].map((t) => entry({ club: 'Driver', tags: [t as LogTag] }))
    const r = clubLogRead(log, 'driver')
    expect(r.mishits).toBe(3)
    expect(r.topMishit).toBe('topped')
    expect(clubLogTip(r)).toMatch(/3 of your last 5 Driver notes were mishits, mostly topped/)
  })
  it('spots a side', () => {
    const log = ['right', 'right', 'right', 'left', 'good'].map((t) => entry({ club: '7 Iron', kind: 'approach', tags: [t as LogTag] }))
    expect(clubLogTip(clubLogRead(log, '7 Iron'))).toMatch(/goes right \(3 times, left 1\)/)
  })
  it('only reads the last ten notes with a club, and leaves putts out', () => {
    const old = Array.from({ length: 6 }, () => entry({ club: 'Driver', tags: ['topped'], at: 1 }))
    const recent = Array.from({ length: 10 }, (_, i) => entry({ club: 'Driver', tags: ['good'], at: 100 + i }))
    const r = clubLogRead([...old, ...recent, entry({ club: 'Driver', kind: 'putt', tags: ['short'], at: 500 })], 'Driver')
    expect(r.count).toBe(10)
    expect(r.mishits).toBe(0)
    expect(clubLogTip(r)).toMatch(/good shots. Trust it/)
  })
  it('adds up patterns across clubs', () => {
    const log = [
      ...['topped', 'topped', 'topped'].map((t) => entry({ club: 'Driver', tags: [t as LogTag], roundId: 'a' })),
      entry({ club: 'PW', kind: 'approach', tags: ['good'], roundId: 'b' }),
    ]
    const p = logPatterns(log)
    expect(p.notes).toBe(4)
    expect(p.rounds).toBe(2)
    expect(p.top[0]).toEqual({ tag: 'topped', count: 3 })
    expect(p.worstClub?.club).toBe('Driver')
    expect(p.tips).toHaveLength(1)
  })
})

describe('last time on this hole', () => {
  const where = { courseId: 'c1', nine: 1, holeNumber: 4 }
  it('finds the newest earlier round only', () => {
    const log = [
      entry({ ...where, roundId: 'old', at: 10, tags: ['good'] }),
      entry({ ...where, roundId: 'last', at: 20, club: 'Driver', tags: ['topped'], yards: 50, note: 'aimed left' }),
      entry({ ...where, roundId: 'last', at: 21, kind: 'approach', tags: ['short'] }),
      entry({ ...where, roundId: 'now', at: 30, tags: ['good'] }),
      entry({ courseId: 'c1', nine: 0, holeNumber: 4, roundId: 'x', at: 40, tags: ['ob'] }),
    ]
    const found = lastTimeHere(log, where, 'now')
    expect(found.map((e) => e.roundId)).toEqual(['last', 'last'])
    expect(lastTimeLine(found, fmt)).toBe('Last time here, tee shot, Driver: Topped · went 50 yd · \u201caimed left\u201d; approach: Short.')
  })
  it('works out the course hole from the round', () => {
    const d = defaults()
    const course = d.courses[0]
    const round: Round = { id: 'r', courseId: course.id, courseName: '', nineOrder: [2, 0], tee: '', startedAt: 0, scores: [], current: 0 }
    expect(whereInRound(round, course, 1)).toEqual({ courseId: course.id, nine: 2, holeNumber: 1 })
    expect(whereInRound(round, course, 12)).toEqual({ courseId: course.id, nine: 0, holeNumber: 3 })
  })
})

describe('guessing the shot', () => {
  it('starts on the tee and moves on', () => {
    expect(guessKind([], 4, false)).toBe('tee')
    expect(guessKind([entry({ kind: 'tee' })], 4, false)).toBe('approach')
    expect(guessKind([entry({ kind: 'tee' })], 3, false)).toBe('short')
    expect(guessKind([entry({ kind: 'short' })], 4, false)).toBe('putt')
  })
})

describe('saving notes', () => {
  const s: Shot = { id: 'shot1', source: 'app', at: 1, roundId: 'r1', hole: 1, clubName: 'Driver', from: ORIGIN, to: offset(ORIGIN, 50 * 0.9144, 0) }
  it('a mishit note keeps its GPS shot out of the distances, and deleting it lets it back', () => {
    let d = { ...defaults(), shots: [s] }
    d = addLogEntry(d, { roundId: 'r1', hole: 1, kind: 'tee', tags: ['topped'], shotId: 'shot1' })
    expect(d.shots[0].excluded).toBe(true)
    d = removeLogEntry(d, d.log[0].id)
    expect(d.shots[0].excluded).toBeUndefined()
    expect(d.log).toHaveLength(0)
  })
  it('a good note leaves the shot alone', () => {
    const d = addLogEntry({ ...defaults(), shots: [s] }, { roundId: 'r1', hole: 1, kind: 'tee', tags: ['good'], shotId: 'shot1' })
    expect(d.shots[0].excluded).toBeUndefined()
  })
  it('deleting a round takes its notes', () => {
    let d = defaults()
    d = { ...d, rounds: [{ id: 'r1', courseId: d.courses[0].id, courseName: '', nineOrder: [0], tee: '', startedAt: 0, scores: [], current: 0 }] }
    d = addLogEntry(d, { roundId: 'r1', hole: 1, kind: 'tee', tags: ['good'] })
    d = addLogEntry(d, { roundId: 'r2', hole: 1, kind: 'tee', tags: ['good'] })
    d = deleteRound(d, 'r1')
    expect(d.log.map((e) => e.roundId)).toEqual(['r2'])
  })
  it('the Caddy tab reads it back', () => {
    let d = defaults()
    const course = d.courses[0]
    const r = (id: string, at: number): Round => ({ id, courseId: course.id, courseName: '', nineOrder: [0, 1], tee: '', startedAt: at, scores: [], current: 0 })
    d = { ...d, rounds: [r('a', 1), r('b', 2)] }
    for (const t of ['topped', 'topped', 'fat'] as LogTag[]) d = addLogEntry(d, { roundId: 'a', hole: 3, kind: 'tee', club: 'Driver', tags: [t], courseId: course.id, nine: 0, holeNumber: 3 })
    const a = logAdvice(d, d.rounds[1], course, 3, 'Driver', fmt)
    expect(a.lastTime).toMatch(/^Last time here, tee shot, Driver: Topped/)
    expect(a.clubTip).toMatch(/mishits/)
  })
})

describe('saved data', () => {
  it('keeps good notes and drops broken ones', () => {
    const { data, dropped } = sanitize({
      log: [
        { id: 'a', roundId: 'r', hole: 2, at: 5, kind: 'approach', tags: ['left', 'nope', 'left'], club: '7 Iron', yards: 140.4, note: 'x'.repeat(700) },
        { id: 'b', roundId: 'r', hole: 2, at: 5, kind: 'flying', tags: ['left'] },
        { id: 'c', roundId: 'r', hole: 99, at: 5, kind: 'tee', tags: ['left'] },
        { id: 'd', roundId: 'r', hole: 1, at: 5, kind: 'tee', tags: [] },
      ],
    })
    expect(data.log).toHaveLength(1)
    expect(data.log[0].tags).toEqual(['left'])
    expect(data.log[0].yards).toBe(140)
    expect(data.log[0].note).toHaveLength(MAX_NOTE)
    expect(dropped).toContain('3 Caddy Log note(s)')
  })
  it('cleans the group on a round', () => {
    const d = defaults()
    const { data } = sanitize({
      courses: d.courses,
      rounds: [{
        id: 'r', courseId: d.courses[0].id, nineOrder: [0], scores: Array(9).fill({}), startedAt: 1, current: 0,
        group: [
          { id: 'p1', name: '  Sam  ', strokes: [5, 'x', 40, 4] },
          { id: 'p1', name: 'Twin', strokes: [] },
          { id: 'p2', name: '', strokes: [] },
        ],
      }],
    })
    expect(data.rounds[0].group).toEqual([{ id: 'p1', name: 'Sam', strokes: [5, null, null, 4, null, null, null, null, null] }])
  })
  it('older saves have an empty log, and the backup check only changes once there are notes', () => {
    const d = sanitize({}).data
    expect(d.log).toEqual([])
    const before = userDataSignature(d)
    expect(userDataSignature({ ...d, log: [] })).toBe(before)
    expect(userDataSignature(addLogEntry(d, { roundId: 'r', hole: 1, kind: 'tee', tags: ['good'] }))).not.toBe(before)
  })
})

describe('group scores', () => {
  it('adds, scores and removes players', () => {
    let d = defaults()
    d = { ...d, rounds: [{ id: 'r', courseId: d.courses[0].id, courseName: '', nineOrder: [0], tee: '', startedAt: 1, scores: Array.from({ length: 9 }, () => ({})), current: 0 }] }
    d = addPlayer(d, 'r', 'Sam')
    d = addPlayer(d, 'r', 'sam')
    expect(d.rounds[0].group).toHaveLength(1)
    const id = d.rounds[0].group![0].id
    d = setPlayerScore(d, 'r', id, 2, 5)
    expect(d.rounds[0].group![0].strokes[2]).toBe(5)
    d = setPlayerScore(d, 'r', id, 2, undefined)
    expect(d.rounds[0].group![0].strokes[2]).toBeNull()
    expect(recentNames(d)).toEqual(['Sam'])
    d = removePlayer(d, 'r', id)
    expect(d.rounds[0].group).toBeUndefined()
  })
  it('stops at a full group', () => {
    let d = defaults()
    d = { ...d, rounds: [{ id: 'r', courseId: d.courses[0].id, courseName: '', nineOrder: [0], tee: '', startedAt: 1, scores: [], current: 0 }] }
    for (const name of ['A', 'B', 'C', 'D', 'E', 'F']) d = addPlayer(d, 'r', name)
    expect(d.rounds[0].group).toHaveLength(5)
  })
})

describe('recap card', () => {
  const holes: Hole[] = [4, 3, 5, 4, 4, 3, 4, 5, 4].map((par, i) => ({ number: i + 1, par, green: {} }))
  const scores: HoleScore[] = [5, 2, 5, 6, 4, 3, 5, 6, 4].map((strokes, i) => ({ strokes, putts: 2, fairway: i % 2 ? 'hit' : 'left' }))
  const base = { log: [] as LogEntry[], shots: [] as Shot[], holes, scores, yards: yardsBetween, fmt }

  it('picks a good shot you logged first', () => {
    const best = bestShot({ ...base, log: [entry({ hole: 2, kind: 'tee', club: '8 Iron', tags: ['good'], note: 'stuck it to 4 feet' })] })
    expect(best).toEqual({ title: 'Hole 2 · Tee shot, 8 Iron', detail: 'stuck it to 4 feet' })
  })
  it('else the longest GPS shot, else the best score', () => {
    const long: Shot = { id: 's', source: 'app', at: 1, hole: 3, clubName: 'Driver', from: ORIGIN, to: offset(ORIGIN, 240 * 0.9144, 0) }
    expect(bestShot({ ...base, shots: [long, { ...long, id: 't', excluded: true, to: offset(ORIGIN, 300 * 0.9144, 0) }] })).toEqual({ title: 'Hole 3 · Driver', detail: '240 yd, your longest of the round' })
    expect(bestShot(base)).toEqual({ title: 'Hole 2 · Par 3', detail: 'Birdie, 2 strokes' })
  })
  it('adds up the round and the group', () => {
    const r = buildRecap({
      ...base,
      course: 'Test Links',
      nineNames: ['North'],
      tee: 'White',
      at: Date.UTC(2026, 11, 20, 15),
      group: [{ id: 'p', name: 'Sam', strokes: [4, 3, 6, null, null, null, null, null, null] }],
    })
    expect(r.strokes).toBe(40)
    expect(r.toPar).toBe('+4')
    expect(r.detail).toBe('North · White tees')
    expect(r.dots.slice(0, 4)).toEqual(['bogey', 'birdie', 'par', 'double'])
    expect(r.stats.map((s) => s.label)).toEqual(['Fairways', 'Greens', 'Putts', 'Birdies', 'Pars'])
    expect(r.stats[0].value).toBe('2/7')
    expect(r.group).toEqual([{ name: 'Sam', strokes: 13, played: 3, toPar: '+1' }])
  })
})

describe('asking about the log', () => {
  it('understands the question and answers from the notes', () => {
    let d = defaults()
    expect(parseQuestion('What does my Caddy Log say?', d)).toEqual({ kind: 'log' })
    expect(parseQuestion('Why do I keep topping it?', d)).toEqual({ kind: 'log' })
    expect(askCaddy('What does my caddy log say?', d).text).toMatch(/empty/)
    for (const t of ['topped', 'topped', 'topped'] as LogTag[]) d = addLogEntry(d, { roundId: 'r', hole: 1, kind: 'tee', club: 'Driver', tags: [t] })
    const a = askCaddy('What does my caddy log say?', d)
    expect(a.text).toBe('From 3 notes over 1 round:')
    expect(a.lines?.[0]).toBe('You log topped (3) most.')
  })
})
