import { describe, expect, it } from 'vitest'
import { STAR_HILL_ID, starHillCourse } from '../data/starHill'
import { courseHandicap } from '../domain/handicap'
import { roundHoles, totals } from '../domain/scoring'
import type { Round, Shot } from '../domain/types'
import { backupJson, backupNudge, coursesJson, dataCounts, NUDGE_AFTER_MS, parseBackup, restoredData, userDataSignature } from '../state/backup'
import { defaults, sanitize } from '../state/data'
import type { AppData } from '../state/data'
import { setPlayerScore } from '../state/log'
import { removeShot, setShotExcluded } from '../state/game'
import { withRound } from '../state/helpers'
import { changeDraft, draftChanged, draftOf, lastHoleUsed, layoutChoices, restoreOriginal, saveDraft, setLayout, undoSave } from '../state/roundEdit'
import { tracking } from '../state/tracking'

// Every round, player and shot here is made up for the tests.
const shot = (id: string, hole: number, extra: Partial<Shot> = {}): Shot => ({
  id, source: 'app', at: 1000 + hole, roundId: 'r1', hole, clubName: '7 Iron', clubId: 'club-7', from: [-77, 34.7], to: [-77, 34.7013], ...extra,
})

function testData(): AppData {
  const course = starHillCourse()
  course.nines[0].holes[0].tee = [-77.06, 34.7]
  course.nines[0].holes[0].green = { middle: [-77.059, 34.701] }
  const holes = [...course.nines[0].holes, ...course.nines[1].holes]
  const round: Round = {
    id: 'r1', courseId: STAR_HILL_ID, courseName: course.name, nineOrder: [0, 1], tee: 'White', startedAt: Date.UTC(2026, 10, 1), finishedAt: Date.UTC(2026, 10, 1, 4), current: 17,
    scores: holes.map((h) => ({ strokes: h.par + 1, putts: 2, ...(h.par > 3 ? { fairway: 'hit' as const } : {}) })),
    group: [{ id: 'p1', name: 'Test Partner', strokes: holes.map((h) => h.par) }],
  }
  const base = defaults()
  return {
    ...base,
    courses: [course],
    rounds: [round],
    shots: [shot('s1', 1), shot('other', 1, { roundId: 'r0' }), shot('s2', 2)],
    log: [{ id: 'l1', roundId: 'r1', hole: 2, at: 5, kind: 'approach', tags: [], note: 'test note', courseId: STAR_HILL_ID, nine: 0, holeNumber: 2 }],
  }
}
const file = (over: object) => JSON.stringify({ app: 'caddy', version: 1, savedAt: '2026-12-01T00:00:00Z', data: testData(), ...over })

describe('reading a backup', () => {
  it('brings everything back, dated when it was made', () => {
    const d = testData()
    const b = parseBackup(backupJson(d))
    expect(b.kind).toBe('full')
    expect(b.warnings).toEqual([])
    expect(dataCounts(b.data)).toEqual(dataCounts(sanitize(d).data))
    expect(b.data.rounds).toEqual(d.rounds)
    const old = parseBackup(file({}))
    const r = restoredData(old)
    expect(r.settings.lastBackupAt).toBe(Date.UTC(2026, 11, 1))
    expect(backupNudge(r)).toBeUndefined()
    // An older file without a date never claims one.
    expect(restoredData(parseBackup(file({ savedAt: undefined }))).settings.lastBackupAt).toBeUndefined()
  })

  it.each([
    ['cut off', file({}).slice(0, 400), /damaged/],
    ['empty text', '', /damaged/],
    ['another app', JSON.stringify({ app: 'other', data: testData() }), /isn't a Caddy backup/],
    ['not an object', 'null', /isn't a Caddy backup/],
    ['no data', file({ data: null }), /missing or empty/],
    ['blank data', file({ data: {} }), /missing or empty/],
    ['data as a list', file({ data: [] }), /missing or empty/],
    ['no rounds list', file({ data: { ...testData(), rounds: undefined } }), /missing or empty/],
    ['no courses', file({ data: { ...testData(), courses: [] } }), /missing or empty/],
    ['courses that are all damaged', file({ data: { ...testData(), courses: [{ id: 'x' }] } }), /can't be read/],
    ['rounds that are all damaged', file({ data: { ...testData(), rounds: [{ id: 'x' }] } }), /can't be read/],
    ['a newer version', file({ version: 2 }), /newer version/],
  ])('refuses a file with %s', (_n, text, why) => {
    expect(() => parseBackup(text)).toThrow(why)
  })

  it('still takes a good file with one damaged item, and says so', () => {
    const d = testData()
    const b = parseBackup(file({ data: { ...d, rounds: [...d.rounds, { id: 'bad' }] } }))
    expect(b.data.rounds).toHaveLength(1)
    expect(b.warnings.join()).toContain('1 round(s)')
  })

  it('notices a file changed after it was saved', () => {
    const f = JSON.parse(backupJson(testData()))
    f.data.rounds[0].scores[0].strokes = 2
    expect(parseBackup(JSON.stringify(f)).warnings.join()).toContain('changed after it was saved')
  })

  it('shares course maps with nothing personal in the file', () => {
    const d = testData()
    d.courses[0] = { ...d.courses[0], historyPar: 71, note: 'my note', source: '18birdies' }
    const text = coursesJson(d)
    for (const gone of ['Test Partner', 'test note', 'historyPar', 'my note', '18birdies', 'rounds', 'strokes', 'carry', 'settings', 'shots']) expect(text).not.toContain(gone)
    const b = parseBackup(text)
    expect(b.kind).toBe('courses')
    expect(b.data.courses[0].nines[0].holes[0].tee).toEqual([-77.06, 34.7])
  })
})

describe('damaged saved data', () => {
  it('says which lists had damage, so they can be kept', () => {
    const d = testData()
    const r = sanitize({ ...d, rounds: [...d.rounds, { id: 'bad' }], shots: 'oops' })
    expect(r.damaged.sort()).toEqual(['rounds', 'shots'])
    expect(r.dropped).toHaveLength(2)
    expect(sanitize(d).damaged).toEqual([])
  })
  it('turns a par or stroke index saved as 0 into a stand-in and a blank', () => {
    const c = starHillCourse()
    c.nines[0].holes[0] = { ...c.nines[0].holes[0], par: 0, handicap: 0 }
    const out = sanitize({ courses: [c] }).data.courses[0]
    expect(out.nines[0].holes[0].par).toBe(4)
    expect(out.nines[0].holes[0].handicap).toBeUndefined()
    expect(out.parsUnchecked).toBe(true)
    expect(sanitize({ courses: [starHillCourse()] }).data.courses[0].parsUnchecked).toBeUndefined()
  })
})

describe('correcting a finished round', () => {
  const edit = (d: AppData) =>
    changeDraft(d, draftOf(d, 'r1')!, (x) => {
      const r = x.rounds[0]
      return withRound(x, { ...r, scores: r.scores.map((s, i) => (i === 0 ? { ...s, strokes: 9 } : s)) })
    })

  it('changes nothing until it is saved, then recalculates and can be undone', () => {
    const d = testData()
    const before = draftOf(d, 'r1')!
    const total = (x: AppData) => totals(roundHoles(x.rounds[0], x.courses[0]), x.rounds[0].scores).strokes
    const draft = edit(d)
    expect(total(d)).toBe(90)
    expect(draftChanged(d, draft)).toBe(true)
    expect(draftChanged(d, before)).toBe(false)
    const saved = saveDraft(d, draft, 777)
    expect(total(saved)).toBe(94)
    expect(saved.rounds[0].editedAt).toBe(777)
    expect(saved.rounds[0].finishedAt).toBe(d.rounds[0].finishedAt)
    expect(undoSave(saved, before)).toEqual(d)
  })

  it('moves the handicap differential', () => {
    const d = testData()
    // Three rounds, the least that make an index.
    d.rounds = [0, 1, 2].map((n) => ({ ...d.rounds[0], id: n ? `r${n + 1}` : 'r1', startedAt: d.rounds[0].startedAt + n * 86_400_000 }))
    const lower = changeDraft(d, draftOf(d, 'r1')!, (x) => {
      const r = x.rounds.find((y) => y.id === 'r1')!
      return withRound(x, { ...r, scores: r.scores.map((s) => ({ ...s, strokes: s.strokes! - 1 })) })
    })
    const was = tracking(d).handicap.index!
    const now = tracking(saveDraft(d, lower)).handicap.index!
    expect(now).toBeLessThan(was)
  })

  it('always keeps the round as it was finished, through a second edit and a reload', () => {
    const d = testData()
    const once = saveDraft(d, edit(d), 1)
    const twice = saveDraft(once, changeDraft(once, draftOf(once, 'r1')!, (x) => setPlayerScore(removeShot(x, 's1'), 'r1', 'p1', 0, 8)), 2)
    expect(twice.shots.map((s) => s.id)).toEqual(['other', 's2'])
    const reloaded = sanitize(JSON.parse(JSON.stringify(twice))).data
    const back = restoreOriginal(reloaded, 'r1', 3)
    const { editedAt, ...round } = back.rounds[0]
    expect(editedAt).toBe(3)
    expect(round).toEqual(d.rounds[0])
    expect(back.shots.map((s) => s.id).sort()).toEqual(['other', 's1', 's2'])
  })

  it('leaves other rounds and their shots alone', () => {
    const d = testData()
    const saved = saveDraft(d, changeDraft(d, draftOf(d, 'r1')!, (x) => setShotExcluded(x, 's2', true)))
    expect(saved.shots.find((s) => s.id === 'other')).toBe(d.shots[1])
    expect(saved.shots.find((s) => s.id === 's2')?.excluded).toBe(true)
    expect(saved.shots.map((s) => s.id)).toEqual(['s1', 'other', 's2'])
  })

  it('counts as changed since the last backup', () => {
    const d = testData()
    const at = 1_000_000_000_000
    const backed = { ...d, settings: { ...d.settings, lastBackupAt: at, lastBackupSig: userDataSignature(d) } }
    expect(backupNudge(backed, at + 2 * NUDGE_AFTER_MS)).toBeUndefined()
    expect(backupNudge(saveDraft(backed, edit(backed)), at + 2 * NUDGE_AFTER_MS)).toBe('stale')
  })

  it('moves to other nines, clearing only answers that no longer fit, and moves its notes', () => {
    const d = testData()
    const moved = setLayout(draftOf(d, 'r1')!, d.courses[0], [2, 1], 'Blue')
    const holes = roundHoles(moved.round, d.courses[0])
    expect(moved.round.scores.map((s) => s.strokes)).toEqual(d.rounds[0].scores.map((s) => s.strokes))
    moved.round.scores.forEach((s, i) => { if (holes[i].par === 3) expect(s.fairway).toBeUndefined() })
    const saved = saveDraft(d, moved)
    expect(saved.log[0]).toMatchObject({ nine: 2, holeNumber: d.courses[0].nines[2].holes[1].number })
    expect(undoSave(saved, draftOf(d, 'r1')!).log).toEqual(d.log)
  })

  it('offers nine holes only when nothing was recorded past the ninth', () => {
    const d = testData()
    expect(lastHoleUsed(d, draftOf(d, 'r1')!)).toBe(18)
    expect(layoutChoices(d.courses[0], 18).every((c) => c.group === 18)).toBe(true)
    d.rounds[0] = { ...d.rounds[0], scores: d.rounds[0].scores.map((s, i) => (i < 9 ? s : {})), group: undefined }
    const draft = draftOf(d, 'r1')!
    expect(lastHoleUsed(d, draft)).toBe(9)
    expect(layoutChoices(d.courses[0], 9).some((c) => c.v === '0')).toBe(true)
    expect(setLayout(draft, d.courses[0], [0], 'White').round.scores).toHaveLength(9)
  })
})

describe('nine-hole Course Handicap', () => {
  it('rounds half the index to a tenth before the slope (Rule 6.1b)', () => {
    // 24.3 / 2 = 12.15 -> 12.2; 12.2 x 139/113 = 15.007 + 0.5 = 15.507 -> 16. Unrounded it would be 15.45 -> 15.
    expect(courseHandicap(24.3, { rating: 36.5, slope: 139, par: 36 }, 9)).toBe(16)
    expect(courseHandicap(24.3, { rating: 72, slope: 113, par: 72 }, 18)).toBe(24)
  })
})
