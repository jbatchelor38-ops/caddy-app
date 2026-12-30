import { describe, expect, it } from 'vitest'
import { findRounds, onlyPlayer, readJson } from '../data/importAny'
import { mergeImport } from '../data/import18birdies'
import { addPlayedCourses } from '../data/playedCourses'
import { defaultBag } from '../domain/bag'
import { parseBackup, backupJson } from '../state/backup'
import { sanitize } from '../state/data'
import { gameSummary } from '../state/game'
import { totalOnly } from '../state/imported'
import { allRounds, full18 } from '../state/stats'
import { tracking } from '../state/tracking'

const find = (json: unknown) => findRounds(json, defaultBag())
const day = (t: number) => new Date(t).toLocaleDateString('en-US')
const H18 = [5, 4, 3, 5, 4, 4, 6, 3, 5, 4, 5, 4, 3, 5, 4, 6, 4, 5] // 79
const P18 = [4, 4, 3, 5, 4, 4, 5, 3, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4] // 72
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const NONE = /No golf rounds were found/

describe('finding rounds in any .json file', () => {
  it('reads a plain list with a score for each hole', () => {
    const r = find([{ date: '2025-06-01', course: 'Test Links', scores: H18 }]).history[0]
    expect(r).toMatchObject({ source: 'file', courseName: 'Test Links', holeStrokes: H18, strokes: 79 })
    expect(day(r.at)).toBe('6/1/2025')
    expect(r.toPar).toBeUndefined() // Never worked out without the pars.
  })

  it('reads a plain list of totals, and says when it took them as 18 holes', () => {
    const f = find({ rounds: [{ Date: '6/20/2025', 'Course Name': 'Test Links', 'Total Score': '92', Putts: 34, Par: 72 }] })
    expect(f.history[0]).toMatchObject({ strokes: 92, putts: 34, toPar: 20 })
    expect(f.history[0].holeStrokes).toEqual(Array(18).fill(null))
    expect(f.assumed18).toBe(1)
    expect(f.monthFirst).toBe(false)
  })

  it('reads hole objects in any order, with pars, putts, fairways and greens', () => {
    const holes = H18.map((strokes, i) => ({ holeNumber: i + 1, par: P18[i], strokes, putts: 2, fairwayHit: i % 2 === 0, gir: strokes <= P18[i] })).reverse()
    const r = find({ export: { user: { name: 'A' }, activities: [{ startTime: '2025-06-01T14:30:00Z', course: { name: 'Test Links' }, holes }] } }).history[0]
    expect(r.holeStrokes).toEqual(H18)
    expect(r).toMatchObject({ strokes: 79, toPar: 79 - sum(P18), putts: 36 })
    // The par 3s have no fairway to hit.
    expect(r.fairways).toMatchObject({ tracked: P18.filter((p) => p !== 3).length, hit: P18.filter((p, i) => p !== 3 && i % 2 === 0).length })
    expect(r.greens?.tracked).toBe(18)
  })

  it('reads a watch export: the card inside each entry, and the course named elsewhere by number', () => {
    const f = find({
      scorecardDetails: [{ scorecard: { id: 1, courseSnapshotId: 77, startTime: '2025-06-01T14:30:00.000Z', strokes: 79, holesCompleted: 18, holes: H18.map((strokes, i) => ({ number: i + 1, strokes, putts: 2, fairwayShotOutcome: ['HIT', 'LEFT', 'RIGHT'][i % 3] })) } }],
      courseSnapshots: [{ courseSnapshotId: 77, name: 'Test Links', roundPar: 72, holePars: P18.join('') }],
    })
    expect(f.history).toHaveLength(1)
    expect(f.history[0]).toMatchObject({ courseName: 'Test Links', strokes: 79, toPar: 7, putts: 36 })
    expect(f.history[0].fairways?.left).toBeGreaterThan(0)
  })

  it('reads a handicap record, with its differential', () => {
    const f = find({ scores: [{ played_at: '2025-06-01', course_name: 'Test Links', adjusted_gross_score: 90, number_of_holes: 18, course_rating: 71.2, slope_rating: 130, differential: 16.3 }] })
    expect(f.history[0]).toMatchObject({ strokes: 90, handicap: 16.3 })
    expect(f.assumed18).toBe(0)
  })

  it('reads holes named one by one, keyed by number, and split into nines', () => {
    const base = { date: '2025-06-01', course: 'Test Links' }
    const named = { ...base, ...Object.fromEntries(H18.map((s, i) => [`Hole ${i + 1}`, String(s)])) }
    const keyed = { ...base, holes: Object.fromEntries(H18.map((s, i) => [i + 1, s])) }
    const nines = { ...base, scorecard: { front9: H18.slice(0, 9), back9: H18.slice(9) } }
    for (const r of [named, keyed, nines]) expect(find([r]).history[0].holeStrokes).toEqual(H18)
  })

  it('turns scores against par into strokes only when it has the pars', () => {
    const over = H18.map((s, i) => s - P18[i])
    expect(find([{ date: '2025-06-01', course: 'Test Links', pars: P18, scores: over }]).history[0].strokes).toBe(79)
    expect(() => find([{ date: '2025-06-01', course: 'Test Links', scores: over }])).toThrow(NONE)
  })

  it('takes a small score beside a total as over par', () => {
    expect(find([{ date: '2025-06-01', course: 'Test Links', score: 19, total: 91, toPar: '+19' }]).history[0]).toMatchObject({ strokes: 91, toPar: 19 })
  })

  it('keeps holes that were not played blank, and gives no score against par for part of a round', () => {
    const r = find([{ date: '2025-06-01', course: 'Test Links', pars: P18, scores: [...H18.slice(0, 12), 0, 0, 0, 0, 0, 0] }]).history[0]
    expect(r.holeStrokes.slice(12)).toEqual(Array(6).fill(null))
    expect(r.toPar).toBeUndefined()
  })

  it('reads nine holes', () => {
    expect(find([{ date: '2025-06-01', course: 'Test Links', scores: H18.slice(0, 9) }]).history[0].holeStrokes).toHaveLength(9)
    expect(find([{ date: '2025-06-01', course: 'Test Links', holes: 9, score: 45 }]).history[0]).toMatchObject({ strokes: 45, holeStrokes: Array(9).fill(null) })
    // 45 with no hole count could be nine holes or a mistake: left alone.
    expect(() => find([{ date: '2025-06-01', course: 'Test Links', score: 45 }])).toThrow(NONE)
  })

  it('reads days first when a date in the file can only be that, and says when it is unsure', () => {
    const at = (dates: string[]) => find(dates.map((date) => ({ date, course: 'Test Links', score: 90 })))
    expect(at(['25/06/2025', '03/04/2025']).history.map((h) => day(h.at))).toEqual(['6/25/2025', '4/3/2025'])
    expect(at(['03/04/2025'])).toMatchObject({ monthFirst: true })
    expect(at(['03/04/2025', '06/25/2025'])).toMatchObject({ monthFirst: false })
  })

  it('keeps a day on its day, with or without a midnight on it, and reads times in seconds', () => {
    const on = (date: unknown) => day(find([{ date, course: 'Test Links', score: 90 }]).history[0].at)
    expect(on('2025-06-01')).toBe('6/1/2025')
    expect(on('2025-06-01T00:00:00.000Z')).toBe('6/1/2025')
    expect(on('20250601')).toBe('6/1/2025')
    expect(on(new Date(2025, 5, 1, 15).getTime() / 1000)).toBe('6/1/2025')
    expect(on({ $date: '2025-06-01T18:00:00Z' })).toBe('6/1/2025')
  })

  it('asks which golfer you are when a file has several', () => {
    const f = find([{ date: '2025-06-01', course: 'Test Links', players: [{ name: 'Ann', scores: H18 }, { name: 'Bo', scores: H18 }, { name: 'Cy', total: 101 }] }])
    expect(f.players).toEqual(['Ann', 'Bo', 'Cy'])
    const cy = onlyPlayer(f, 'Cy')
    expect(cy.history).toHaveLength(1)
    expect(cy.history[0]).toMatchObject({ strokes: 101, courseName: 'Test Links' })
    expect(JSON.stringify(cy.history)).not.toContain('Cy')
    expect(find([{ date: '2025-06-01', course: 'Test Links', player: 'Ann', scores: H18 }]).players).toEqual([])
  })

  it('still reads an 18Birdies file its own way', () => {
    const f = find({ myData: { activityData: { rounds: [{ id: 'r1', timestamp: Date.UTC(2025, 5, 1), holeStrokes: H18, strokes: 79, stats: {} }] } } })
    expect(f).toMatchObject({ from: '18birdies' })
    expect(f.history[0].id).toBe('18birdies:r1')
  })

  it('finds nothing in files with no golf in them, and says so', () => {
    const files: unknown[] = [
      {}, [], null, 5, 'hello', [null, [null]],
      { name: 'app', version: '1.0.0', dependencies: { a: '^1' } },
      { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: { date: '2025-06-01', score: 90 } }] },
      [{ date: '2025-06-01', score: 92 }, { date: '2025-06-02', score: 88 }],
      [{ endTime: '2025-06-01 10:00', artistName: 'X', trackName: 'Y', msPlayed: 90 }],
      [{ timestamp: 1748800000, lat: 1, lng: 2, total: 100 }],
      { workouts: [{ date: '2025-06-01', sets: 3, reps: [10, 10, 10, 8, 8, 8, 6, 6, 6], total: 72 }] },
      { courses: [{ id: 1, name: 'Test Links', par: 72, holes: P18.map((par, i) => ({ number: i + 1, par, handicap: i + 1, yards: 400 })) }] },
    ]
    for (const f of files) expect(() => find(f), JSON.stringify(f)).toThrow(NONE)
  })

  it('says when scores have no dates', () => {
    expect(() => find([{ course: 'Test Links', score: 90 }])).toThrow(/no dates/)
  })

  it('points a Caddy backup to where it is restored', () => {
    expect(() => find(JSON.parse(backupJson(sanitize({}).data)))).toThrow(/Restore Backup/)
  })

  it('copes with very deep and very odd files', () => {
    let deep: unknown = { date: '2025-06-01', course: 'x', score: 90 }
    for (let i = 0; i < 5000; i++) deep = { a: deep }
    expect(() => find(deep)).toThrow(NONE)
    const odd = JSON.parse('{"__proto__":{"date":"2025-06-01"},"course":{"name":5},"scores":[1,"x"],"date":{},"holes":[{}],"par":[]}') as unknown
    expect(() => find(odd)).toThrow(NONE)
  })

  it('reads one record per line, a byte order mark, and explains zips and broken files', () => {
    expect(readJson('\uFEFF{"a":1}')).toEqual({ a: 1 })
    expect(readJson('{"a":1}\n{"a":2}\n')).toEqual([{ a: 1 }, { a: 2 }])
    expect(() => readJson('PK\u0003\u0004')).toThrow(/zip/)
    expect(() => readJson('{"a":')).toThrow(/couldn't be read/)
    expect(() => readJson(' ')).toThrow(/empty/)
  })
})

describe('keeping the rounds from a file', () => {
  const empty = () => sanitize({}).data
  const totals = Array.from({ length: 4 }, (_, i) => ({ date: `2025-06-0${i + 1}`, course: 'Test Links', score: 90 + i, par: 72, holes: 18, differential: 15 + i }))

  it('adds nothing the second time, or for a round already brought from 18Birdies', () => {
    const imp = find(totals)
    const once = mergeImport(empty(), imp)
    expect(once.rounds).toBe(4)
    expect(mergeImport(once.data, find(totals)).rounds).toBe(0)
    const birdies = find({ myData: { activityData: { rounds: [{ id: 'r1', timestamp: new Date(2025, 5, 1, 9).getTime(), holeStrokes: H18, strokes: 79, stats: {} }] } } })
    const have = mergeImport(empty(), birdies).data
    expect(mergeImport(have, find([{ date: '2025-06-01', course: 'Test Links', scores: H18 }])).rounds).toBe(0)
    expect(mergeImport(have, find([{ date: '2025-06-01', course: 'Test Links', score: 79 }])).rounds).toBe(0)
    expect(mergeImport(have, find([{ date: '2025-06-01', course: 'Test Links', score: 85 }])).rounds).toBe(1)
  })

  it('keeps them through a save, a load and a backup, and counts them in stats and handicap', () => {
    const d = mergeImport(empty(), find(totals)).data
    const back = parseBackup(backupJson(d)).data
    expect(back.history).toEqual(d.history)
    expect(back.history.every(totalOnly)).toBe(true)
    expect(full18(allRounds(back))).toHaveLength(4)
    expect(allRounds(back)[0].toPar).toBe(18)
    expect(gameSummary(back).scoring.rounds).toBe(4)
    expect(tracking(back).handicap.index).toBeDefined()
    expect(addPlayedCourses(back.courses, back.history, back.shots).some((c) => c.name === 'Test Links')).toBe(true)
  })
})
