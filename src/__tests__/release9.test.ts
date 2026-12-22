import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { bagFromSeven } from '../domain/setup'
import { inTournament } from '../domain/tournament'
import type { Course, Round } from '../domain/types'
import type { Fix } from '../platform/location'
import { askCaddy, suggestedQuestions } from '../state/ask'
import type { LiveHole } from '../state/askLive'
import { defaults, sanitize } from '../state/data'
import type { AppData } from '../state/data'
import { heightSpots, isReady } from '../state/offline'
import { needsSetup } from '../state/setup'
import { sameFix } from '../state/useLocation'

// Made-up data only.
const course: Course = {
  id: 'c1', name: 'Made-up Links', center: [-100, 40], tees: ['White'], updatedAt: 1,
  nines: [{ name: 'Oaks', holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: 4, handicap: i + 1, yards: { White: 350 }, green: {} })) }],
}
const holes = course.nines[0].holes
const round = (over: Partial<Round> = {}): Round => ({ id: 'r1', courseId: 'c1', courseName: 'Made-up Links', nineOrder: [0], tee: 'White', startedAt: 1_700_000_000_000, current: 4, scores: holes.map(() => ({})), ...over })
const data = (over: Partial<AppData> = {}): AppData => ({ ...defaults(), courses: [course], ...over })
const live = (over: Partial<LiveHole> = {}): LiveHole => ({
  hole: 5, name: 'Oaks 5', par: 4, onTee: false, roundId: 'r1',
  order: holes.map((h) => ({ courseId: 'c1', nine: 0, number: h.number })),
  holes, scores: holes.map((_, i) => (i < 4 ? { strokes: 5 } : {})), target: false,
  to: { front: 140, middle: 152, back: 165 }, playsLike: 160, wind: '10 mph into you',
  call: { play: 'hit your 7 Iron', club: '7 Iron', why: 'Aim at the middle of the green.', approach: true, putt: false },
  options: [{ kind: 'recommended', club: '7 Iron', approach: true, risk: 'some', reasons: [], why: 'It\u2019s the closest club to the distance.' }],
  hazards: [{ kind: 'water', label: 'Water across', side: 'across', reach: 120, clear: 135, clearToday: 142 }],
  clubs: [{ name: '7 Iron', carry: 155 }], ifLie: () => ({ play: 'hit your 7 Iron' }), ...over,
})
const said = (q: string, l: LiveHole, d = data()) => {
  const a = askCaddy(q, d, undefined, l)
  return [a.text, ...(a.lines ?? [])].join(' ')
}

describe('Tournament Mode', () => {
  it('lasts until the round is finished', () => {
    expect(inTournament(round({ tournament: true }))).toBe(true)
    expect(inTournament(round({ tournament: true, finishedAt: 5 }))).toBe(false)
    expect(inTournament(round())).toBe(false)
    expect(inTournament(undefined)).toBe(false)
  })
  const advice = [
    'What should I hit?', 'What should I hit from 150 yards?', 'Should I go for the green?', 'What\u2019s my safest option?', 'What if my ball is in deep rough?',
    'What does it play like?', 'How far do I hit my 7 iron?', 'Can I carry the water?', 'Where should I aim?', 'What\u2019s the wind doing?', 'What should I practice?', 'help', 'zzz',
  ]
  it.each(advice)('never names a club, a line or a plays-like number for %s', (q) => {
    const t = said(q, live({ tournament: true }))
    expect(t).not.toMatch(/\b(iron|wood|hybrid|wedge|driver)\b/i)
    expect(t).not.toMatch(/plays? (like|as)|mph|aim at|lay up|142|160/i)
  })
  it('still measures', () => {
    expect(said('How far to the middle?', live({ tournament: true }))).toContain('152')
    expect(said('How far to the water?', live({ tournament: true }))).toMatch(/120.*135/)
  })
  it('gives the advice back without it', () => {
    expect(said('What should I hit?', live())).toContain('7 Iron')
  })
  it('suggests only questions it will answer', () => {
    for (const q of suggestedQuestions(data(), live({ tournament: true }))) expect(said(q, live({ tournament: true }))).not.toContain('can\u2019t help')
  })
})

describe('saved data', () => {
  it('keeps the new settings and the round\u2019s mode, and drops nonsense', () => {
    const d = data({ rounds: [round({ tournament: true })], settings: { ...defaults().settings, batterySaver: true, setupDone: true } })
    const back = sanitize(JSON.parse(JSON.stringify(d))).data
    expect(back.rounds[0].tournament).toBe(true)
    expect(back.settings).toMatchObject({ batterySaver: true, setupDone: true })
    const odd = sanitize({ ...d, rounds: [{ ...round(), tournament: 'yes' }], settings: { ...d.settings, batterySaver: 3 } }).data
    expect(odd.rounds[0].tournament).toBeUndefined()
    expect(odd.settings.batterySaver).toBeUndefined()
  })
  it('leaves old data as it was', () => {
    const back = sanitize(JSON.parse(JSON.stringify(data({ rounds: [round()] })))).data
    expect('tournament' in back.rounds[0] && back.rounds[0].tournament !== undefined).toBe(false)
    expect(back.settings.batterySaver).toBeUndefined()
  })
})

describe('first-time setup', () => {
  const fresh = () => ({ ...defaults() })
  it('greets only someone with nothing in the app', () => {
    expect(needsSetup(fresh())).toBe(true)
    expect(needsSetup({ ...fresh(), rounds: [round()] })).toBe(false)
    expect(needsSetup({ ...fresh(), courses: [course] })).toBe(false)
    expect(needsSetup({ ...fresh(), settings: { ...fresh().settings, setupDone: true } })).toBe(false)
    expect(needsSetup({ ...fresh(), settings: { ...fresh().settings, lastBackupAt: 1 } })).toBe(false)
  })
  it('never offers to rescale clubs someone has set, but isn\u2019t cut off by saving them', () => {
    const own = { ...fresh(), bag: defaultBag().map((c, i) => (i ? c : { ...c, carry: 241 })) }
    expect(needsSetup(own)).toBe(false)
    expect(needsSetup(own, true)).toBe(true)
  })
  it('sizes the bag from a 7 iron', () => {
    const usual = defaultBag()
    const seven = usual.find((c) => c.name === '7 Iron')!.carry
    expect(bagFromSeven(seven).map((c) => c.carry)).toEqual(usual.map((c) => (c.name === '7 Iron' ? c.carry : Math.round(c.carry / 5) * 5)))
    const short = bagFromSeven(120)
    expect(short.find((c) => c.name === '7 Iron')!.carry).toBe(120)
    short.forEach((c, i) => expect(c.carry).toBeLessThan(usual[i].carry + 1))
    // Still longest to shortest, in the same order as before.
    for (const n of [60, 97, 155, 230]) {
      const b = bagFromSeven(n)
      for (let i = 1; i < b.length; i++) if (usual[i].carry < usual[i - 1].carry) expect(b[i].carry).toBeLessThanOrEqual(b[i - 1].carry)
    }
  })
  it('keeps clubs switched off', () => {
    const bag = defaultBag().map((c, i) => ({ ...c, enabled: i !== 1 }))
    expect(bagFromSeven(150, bag)[1].enabled).toBe(false)
  })
})

describe('offline', () => {
  it('is ready only when the photos are really there', () => {
    const r = { photos: 100, photosNeeded: 100, heights: 0, heightsNeeded: 36 }
    expect(isReady(r)).toBe(true)
    expect(isReady({ ...r, photos: 97 })).toBe(false)
    expect(isReady({ ...r, photos: 0, photosNeeded: 0 })).toBe(false)
  })
  it('counts only spots that are mapped', () => {
    expect(heightSpots(course)).toEqual([])
    const one = { ...course, nines: [{ name: 'Oaks', holes: [{ ...holes[0], tee: [-100, 40] as [number, number], green: { middle: [-100, 40.003] as [number, number] } }] }] }
    expect(heightSpots(one)).toHaveLength(2)
  })
})

describe('GPS readings that say nothing new', () => {
  const fix = (east: number, accuracy = 5): Fix => ({ position: [-100 + east / (111_195 * Math.cos((40 * Math.PI) / 180)), 40], accuracy, timestamp: 1 }) as Fix
  it('skips a jitter, never a step', () => {
    expect(sameFix(fix(0), fix(0.3))).toBe(true)
    expect(sameFix(fix(0), fix(0.7))).toBe(false)
  })
  it('never hides GPS going weak', () => {
    expect(sameFix(fix(0, 19.8), fix(0, 20.3))).toBe(false)
    expect(sameFix(fix(0, 5), fix(0, 7))).toBe(false)
  })
})
