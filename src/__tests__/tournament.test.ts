import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { afterGap, allowed, maxGreenZoom, PERMISSIONS, STILL_ON, switchTournament, tournamentOn, tournamentStory, TURNED_OFF } from '../domain/tournament'
import type { Feature } from '../domain/tournament'
import type { Course, LngLat, Round, Shot } from '../domain/types'
import { askCaddy, suggestedQuestions } from '../state/ask'
import { defaults, sanitize } from '../state/data'
import type { AppData } from '../state/data'
import { gameSummary } from '../state/game'
import { beforeToday, caddyAdvice, holeView, underWay } from '../state/round'

// Made-up data only.
const at = (y: number): LngLat => [-100, 40 + (y * 0.9144) / 111_195]
const course: Course = {
  id: 'c1', name: 'Made-up Links', center: [-100, 40], tees: ['White'], updatedAt: 1,
  nines: [{ name: 'Oaks', holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: 4, handicap: i + 1, tee: at(0), green: { front: at(385), middle: at(400), back: at(415) } })) }],
}
const round = (over: Partial<Round> = {}): Round => ({ id: 'r1', courseId: 'c1', courseName: 'Made-up Links', nineOrder: [0], tee: 'White', startedAt: 1_700_000_000_000, current: 0, scores: course.nines[0].holes.map(() => ({})), ...over })
const data = (r: Round, over: Partial<AppData> = {}): AppData => ({ ...defaults(), courses: [course], bag: defaultBag(), rounds: [r], activeRoundId: r.id, ...over })
const windy = { weather: { at: Date.now(), windMph: 20, windFromDeg: 0, tempF: 45 }, fromFt: 0, toFt: 60 }
const advise = (r: Round, from: number, target?: LngLat) => caddyAdvice(data(r), holeView(r, course), at(from), 'good', target, windy)

describe('Tournament Mode permissions', () => {
  // The table itself, written out, so a change to it is always a decision.
  const expected: Record<Feature, boolean> = { distance: true, map: true, scoring: true, tracking: true, past: true, clubPick: false, aim: false, slope: false, weather: false, today: false, plan: false }
  it('allows exactly this', () => {
    for (const f of Object.keys(PERMISSIONS) as Feature[]) {
      expect(allowed(f, true), f).toBe(expected[f])
      expect(allowed(f, false), f).toBe(true)
    }
    expect(TURNED_OFF.length + STILL_ON.length).toBe(Object.keys(expected).length)
  })
})

describe('the caddy\u2019s pick', () => {
  // Off the tee, a lay-up, into the green, between clubs, a pitch, by the green.
  it.each([0, 120, 240, 253, 290, 350, 380, 397])('is never worked out from %i yards', (from) => {
    const usual = advise(round(), from)
    expect(usual.advice).toBeDefined()
    const t = advise(round({ tournament: true }), from)
    expect(t.advice).toBeUndefined()
    expect(t.playsLike).toBeUndefined()
    expect(t.clubInWind).toBeUndefined()
    expect(t.steadier).toBeUndefined()
    // The measured distance is the same one.
    expect(t.yards).toBe(usual.yards)
  })
  it('stays off for a spot you tapped', () => {
    expect(advise(round(), 200, at(350)).playsLike).toBeDefined()
    expect(advise(round({ tournament: true }), 200, at(350))).toMatchObject({ advice: undefined, playsLike: undefined })
  })
  it('comes back when the round is finished', () => {
    expect(advise(round({ tournament: true, finishedAt: 5 }), 250).advice).toBeDefined()
  })
})

describe('asking from a screen that doesn\u2019t follow the round', () => {
  it.each(['What club for 150?', 'What should I practice?', 'How do I play Oaks 3?', 'My distances', 'What should I hit?'])('won\u2019t answer %s', (q) => {
    const d = data(round({ tournament: true }))
    const a = askCaddy(q, d)
    expect([a.text, ...(a.lines ?? [])].join(' ')).not.toMatch(/\b(iron|wood|hybrid|wedge|driver)\b/i)
    expect(a.text).toContain('Tournament Mode')
    expect(suggestedQuestions(d)).not.toContain('What club for 150?')
  })
  it('answers with the mode off', () => {
    expect(askCaddy('What club for 150?', data(round())).text).toMatch(/for 150/)
  })
})

describe('the Game tab', () => {
  it('leaves out everything from the round being played', () => {
    const shot: Shot = { id: 's1', at: 1, source: 'app', roundId: 'r1', hole: 1, clubId: '7i', clubName: '7 Iron', from: at(250), to: at(395) } as Shot
    const scores = course.nines[0].holes.map(() => ({ strokes: 5, fairway: 'right' as const }))
    const old = round({ id: 'r0', finishedAt: 2 })
    const now = round({ tournament: true, scores })
    const d = data(now, { rounds: [now, old], shots: [shot] })
    const b = beforeToday(d)
    expect(b.rounds).toEqual([old])
    expect(b.shots).toEqual([])
    expect(gameSummary(d).fairways).not.toEqual(gameSummary(b).fairways)
  })
})

describe('switching it during a round', () => {
  it('keeps no note before the round is under way', () => {
    const r = switchTournament(switchTournament(round(), true, false), false, false)
    expect(r).toEqual(round())
  })
  it('keeps the hole each time after that', () => {
    const off = switchTournament(round({ tournament: true, current: 2 }), false, true)
    expect(off.tournament).toBeUndefined()
    expect(tournamentStory(off)).toBe('Tournament Mode was on from the start, off at Hole 3.')
    const on = switchTournament({ ...off, current: 4 }, true, true)
    expect(on.tournament).toBe(true)
    expect(tournamentStory(on)).toBe('Tournament Mode was on from the start, off at Hole 3, on at Hole 5.')
    expect(tournamentStory(switchTournament(round({ current: 3 }), true, true))).toBe('Tournament Mode was off from the start, on at Hole 4.')
    expect(tournamentStory(round({ tournament: true }))).toBeUndefined()
  })
  it('notes a round that was deleted and put back', () => {
    const r = afterGap(round({ tournament: true, current: 5 }), true)
    expect(r.tournament).toBe(true)
    expect(r.tournamentLog).toEqual([{ hole: 6, on: false }, { hole: 6, on: true }])
    expect(afterGap(round({ current: 5 }), true)).toEqual(round({ current: 5 }))
  })
  it('knows when a round is under way', () => {
    expect(underWay(data(round()), round())).toBe(false)
    expect(underWay(data(round()), round({ current: 1 }))).toBe(true)
    expect(underWay(data(round()), round({ scores: [{ strokes: 4 }] }))).toBe(true)
  })
  it('survives a save and a backup, and drops nonsense', () => {
    const kept = [{ hole: 3, on: false }]
    const back = (log: unknown) => sanitize(JSON.parse(JSON.stringify(data({ ...round(), tournamentLog: log } as Round)))).data.rounds[0].tournamentLog
    expect(back(kept)).toEqual(kept)
    expect(back([...kept, null, { hole: 99, on: true }, { hole: 2 }, 'x'])).toEqual(kept)
    expect(back('yes')).toBeUndefined()
  })
})

describe('pictures of a green', () => {
  it('stay under 3/8 inch for 5 yards', () => {
    for (const lat of [0, 25, 34.7, 45, 58]) {
      const metersPerPoint = (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** maxGreenZoom(lat)
      expect((5 * 0.9144) / metersPerPoint / 153).toBeLessThan(0.375)
    }
  })
  it('knows the round from the saved data', () => {
    expect(tournamentOn(data(round({ tournament: true })))).toBe(true)
    expect(tournamentOn(data(round()))).toBe(false)
    expect(tournamentOn(defaults())).toBe(false)
  })
})
