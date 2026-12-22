import { describe, expect, it, vi } from 'vitest'
import { defaultBag } from '../domain/bag'
import { inStyle, manner, PERSONAS } from '../domain/persona'
import type { Moment } from '../domain/persona'
import { tidyScore } from '../domain/scoring'
import { plainWords, readTold, yesNo } from '../domain/spoken'
import type { Course, Round, Shot } from '../domain/types'
import { askCaddy, parseQuestion, suggestedQuestions } from '../state/ask'
import type { LiveHole } from '../state/askLive'
import { defaults, sanitize } from '../state/data'
import type { AppData } from '../state/data'

// Made-up data only.
const nine = (name: string) => ({ name, holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: i === 2 ? 3 : 4, handicap: i + 1, yards: { White: 350 }, green: {} })) })
const course: Course = { id: 'c1', name: 'Made-up Links', center: [-100, 40], tees: ['White'], updatedAt: 1, nines: [nine('Oaks'), nine('Elms')] }
const round = (over: Partial<Round> = {}): Round => ({ id: 'r1', courseId: 'c1', courseName: 'Made-up Links', nineOrder: [0, 1], tee: 'White', startedAt: 1_700_000_000_000, current: 4, scores: Array.from({ length: 18 }, () => ({})), ...over })
const data = (over: Partial<AppData> = {}): AppData => ({ ...defaults(), courses: [course], ...over })
const bag = defaultBag()
const club = (n: string) => bag.find((c) => c.name === n)!
const holes = [...course.nines[0].holes, ...course.nines[1].holes]

const live = (over: Partial<LiveHole> = {}): LiveHole => ({
  hole: 5, name: 'Oaks 5', par: 4, onTee: false, roundId: 'r1',
  order: [0, 1].flatMap((n) => course.nines[n].holes.map((h) => ({ courseId: 'c1', nine: n, number: h.number }))),
  holes, scores: holes.map((_, i) => (i < 4 ? { strokes: 5 } : {})), target: false,
  to: { front: 140, middle: 152, back: 165 }, playsLike: 160, wind: '10 mph into you',
  call: { play: 'hit your 7 Iron', club: '7 Iron', why: 'Aim at the middle of the green.', approach: true, putt: false },
  options: [
    { kind: 'safe', club: '9 Iron', approach: false, risk: 'low', reasons: [], why: 'Short of the water, so it\u2019s out of play.', leaves: 40 },
    { kind: 'recommended', club: '7 Iron', approach: true, risk: 'some', reasons: ['it clears the water by about 15 yd'], why: 'It\u2019s the closest club to the distance.' },
  ],
  hazards: [{ kind: 'water', label: 'Water across', side: 'across', reach: 120, clear: 135, clearToday: 142 }, { kind: 'bunker', label: 'Bunker right', side: 'right', reach: 140, clear: 155 }],
  clubs: [{ name: '6 Iron', carry: 165 }, { name: '7 Iron', carry: 155 }, { name: '8 Iron', carry: 145 }],
  ifLie: (l) => ({ play: l === 'deepRough' ? 'hit your 8 Iron' : 'hit your 7 Iron' }),
  ...over,
})
const ask = (q: string, l?: LiveHole, d = data()) => askCaddy(q, d, undefined, l)
const kind = (q: string) => parseQuestion(q, data()).kind

describe('the ten questions in the plan', () => {
  it('What should I hit from 150 yards?', () => {
    expect(parseQuestion('What should I hit from 150 yards?', data())).toEqual({ kind: 'club', yards: 150 })
    expect(ask('What should I hit from 150 yards?').text).toMatch(/Iron.* for 150 yd/)
    expect(ask('what should i hit from one fifty').text).toBe(ask('what should i hit from 150').text)
  })
  it('Should I go for the green?', () => {
    const yes = ask('Should I go for the green?', live())
    expect(yes.text).toBe('Yes, the 7 Iron is the play for the green.')
    expect(yes.lines?.join(' ')).toContain('lay up with your 9 Iron and leave about 40 yd')
    const lay = ask('should I go for it', live({ options: [
      { kind: 'recommended', club: '8 Iron', approach: false, risk: 'low', reasons: [], why: 'Laying up beats going for it: it only just clears the water.', leaves: 60 },
      { kind: 'attack', club: '3 Wood', approach: true, risk: 'high', reasons: ['it only just clears the water'], why: 'x' },
    ] }))
    expect(lay.text).toBe('I\u2019d lay up with your 8 Iron and leave about 60 yd.')
    expect(lay.lines?.[1]).toContain('3 Wood is high risk')
    const far = ask('Should I go for the green?', live({ to: { middle: 340 }, options: [], call: { play: 'hit your Driver', club: 'Driver', why: '', approach: false, putt: false }, onTee: true }))
    expect(far.text).toContain('Not off this tee')
  })
  it('What if my ball is in deep rough?', () => {
    const a = ask('What if my ball is in deep rough?', live())
    expect(a.text).toBe('From deep rough, hit your 8 Iron.')
    expect(a.lines?.[0]).toContain('get it back in play first')
    expect(ask('What if my ball is in deep rough?').text).toContain('From deep rough')
  })
  it('How far do I need to carry the water?', () => {
    const a = ask('How far do I need to carry the water?', live())
    expect(a.text).toBe('142 yd to carry the water as it plays today.')
    // 145 leaves only 3 yards to spare, so not the 8 Iron.
    expect(a.lines?.[0]).toContain('Your 7 Iron is the shortest club that clears it')
    expect(ask('how far to carry the water', live({ hazards: [] })).text).toContain('No water is mapped')
    expect(ask('how far to carry the water', live({ clubs: [{ name: '9 Iron', carry: 135 }] })).lines?.[0]).toContain('110 yd or less')
  })
  it('What\u2019s my safest option?', () => {
    expect(ask('What\u2019s my safest option?', live()).text).toBe('Your 9 Iron, leaving about 40 yd.')
    expect(ask('whats my safest option', live({ options: live().options.slice(1) })).text).toContain('The caddy\u2019s call is the safest')
  })
  it('Which club am I most consistent with?', () => {
    const shot = (c: string, i: number, bad: boolean): Shot => ({ id: `${c}${i}`, source: 'app', at: i, clubName: c, clubId: club(c).id, from: [-100, 40], to: [-100, 40 + (club(c).carry * 0.9144) / 111_195], ...(bad ? { excluded: true } : {}) })
    const shots = [...Array.from({ length: 12 }, (_, i) => shot('8 Iron', i, i < 1)), ...Array.from({ length: 12 }, (_, i) => shot('Driver', i, i < 6))]
    const d = data({ shots })
    expect(ask('Which club am I most consistent with?', undefined, d).text).toBe('Your 8 Iron.')
    expect(ask('Which club am I most consistent with?', undefined, d).lines?.[0]).toContain('1 mishit in your last 12')
    expect(ask('which is my worst club', undefined, d).text).toContain('Driver')
    expect(ask('Which club am I most consistent with?').text).toContain('at least 10 logged shots')
  })
  it('How have I played this hole before?', () => {
    const done = (id: string, s: number) => round({ id, finishedAt: 2, scores: Array.from({ length: 18 }, () => ({ strokes: s })) })
    const d = data({ rounds: [done('a', 5), done('b', 6), done('c', 4)] })
    const a = ask('How have I played this hole before?', live(), d)
    expect(a.text).toBe('You average 5 on Oaks 5, a par 4: 1 over.')
    expect(a.lines?.[0]).toBe('From 3 rounds. Your best there is 4.')
    expect(ask('how have I played Elms 2 before', undefined, d).text).toContain('Elms 2')
    expect(ask('how do I usually do on hole 12', live(), d).text).toContain('Elms 3')
    expect(ask('How have I played this hole before?', live()).text).toContain('don\u2019t have a score')
    // Without a round it asks which one.
    expect(ask('How have I played this hole before?', undefined, d).unsure).toBe(true)
  })
  it('What\u2019s costing me the most strokes? and What should I practice this week?', () => {
    expect(kind('What\u2019s costing me the most strokes?')).toBe('weakest')
    expect(kind('What should I practice this week?')).toBe('practice')
  })
  it('What do I need to shoot to break 90?', () => {
    // 20 strokes through 4 holes (par 15): 69 left on the last 14.
    const a = ask('What do I need to shoot to break 90?', live())
    expect(a.text).toBe('69 or better on the last 14 holes.')
    expect(a.lines?.[0]).toBe('They\u2019re a par 55, so that\u2019s 14 over from here.')
    expect(ask('What do I need to shoot to break 90?').text).toBe('Here\u2019s what it takes to break 90.')
    const nineOnly = ask('what do I need to break 90', live({ holes: holes.slice(0, 9), scores: holes.slice(0, 9).map(() => ({})) }))
    expect(nineOnly.text).toBe('44 or better on the 9 holes.')
    expect(nineOnly.lines?.[0]).toContain('playing nine')
  })
})

describe('the shot in front of you', () => {
  it('gives the call, yardages, wind and where you stand', () => {
    expect(ask('what should I hit', live()).text).toBe('7 Iron. 152 yd to the green, plays like 160 yd.')
    expect(ask('what\u2019s the play here?', live()).lines).toEqual(['Aim at the middle of the green.'])
    expect(ask('how far to the back?', live()).text).toBe('165 yd to the back.')
    expect(ask('how far am I', live()).text).toBe('152 yd to the middle, and it plays like 160 yd.')
    expect(ask('how far is the pin', live()).text).toContain('haven\u2019t set the pin')
    expect(ask('how\u2019s the wind', live()).text).toBe('10 mph into you.')
    expect(ask('how am I doing', live()).text).toBe('20 through 4 holes, +5.')
    expect(ask('should I hit driver', live({ onTee: true, call: { play: 'hit your 3 Wood', club: '3 Wood', why: '', approach: false, putt: false } })).text).toBe('I\u2019d hit your 3 Wood here.')
  })
  it('says what\u2019s missing when there\u2019s no fix, never a number', () => {
    const l = live({ blocked: 'Waiting for GPS.', call: undefined, options: [], hazards: [], to: {}, playsLike: undefined })
    for (const q of ['what should I hit', 'should I go for the green', 'my safest option', 'how far to the middle', 'carry the water']) expect(ask(q, l).text).toBe('Waiting for GPS.')
  })
  it('asks for a distance when there\u2019s no round', () => {
    const a = ask('What should I hit?')
    expect(a.unsure).toBe(true)
    expect(a.text).toContain('From how far?')
  })
})

describe('questions it can\u2019t place', () => {
  it('asks back instead of answering something else', () => {
    const d = data()
    for (const q of ['what is the capital of France', 'should I wear a hat', 'who won the masters', 'my father plays golf', 'banana']) {
      const a = askCaddy(q, d)
      expect(a.unsure, q).toBe(true)
      expect(a.follow?.length ?? 0, q).toBeGreaterThan(0)
      expect(a.lines, q).toBeUndefined()
    }
  })
  it('offers the nearest question for a typo', () => {
    expect(ask('praktice').follow).toContain('What should I practice?')
    expect(ask('consistant').follow).toContain('Which club am I most consistent with?')
  })
  it('doesn\u2019t take any number for a distance, or any "left" for a miss', () => {
    expect(kind('I shot 95 yesterday')).not.toBe('club')
    expect(kind('how many strokes do I have left')).not.toBe('misses')
    expect(kind('why does it always go left')).toBe('misses')
    expect(kind('150')).toBe('club')
  })
  it('only suggests questions it can answer', () => {
    for (const l of [undefined, live()]) for (const q of suggestedQuestions(data(), l)) expect(askCaddy(q, data(), undefined, l).unsure, q).toBeFalsy()
  })
})

describe('what you tell the caddy', () => {
  const told = (t: string, par = 4) => readTold(t, { bag, par: () => par })
  it('reads the example in the plan', () => {
    expect(told('I made a five with two putts and missed the fairway right.')).toEqual({ kind: 'score', score: { strokes: 5, putts: 2, fairway: 'right' }, check: [] })
  })
  it('reads scores said other ways', () => {
    expect(told('bogey, one putt')).toMatchObject({ score: { strokes: 5, putts: 1 } })
    expect(told('I got a 6 on hole 4 with 3 putts')).toMatchObject({ hole: 4, score: { strokes: 6, putts: 3 } })
    expect(told('put me down for a double')).toMatchObject({ score: { strokes: 6 } })
    expect(told('Made a 4 to putts hit the fairway')).toMatchObject({ score: { strokes: 4, putts: 2, fairway: 'hit' } })
    expect(told('took a seven with a penalty')).toMatchObject({ score: { strokes: 7, penalties: 1 } })
    expect(told('hole in one', 3)).toMatchObject({ score: { strokes: 1, putts: 0 } })
  })
  it('asks about what doesn\u2019t add up', () => {
    expect(told('I made a bogey 6 with 2 putts')).toMatchObject({ score: { strokes: 6 } })
    expect((told('I made a six, a bogey') as { check: string[] }).check[0]).toContain('is a 5 on this par 4')
    expect(told('I made a 3 with 3 putts')).toMatchObject({ score: { strokes: 3 } })
    expect((told('I made a five and missed the fairway') as { check: string[] }).check[0]).toContain('Which side')
    // No fairway on a par 3.
    expect((told('I made a 4 and missed the fairway left', 3) as { score: object }).score).toEqual({ strokes: 4 })
  })
  it('reads clubs, lies and notes', () => {
    expect(told('use my seven iron')).toMatchObject({ kind: 'club', club: { name: '7 Iron' } })
    expect(told('I\u2019m going with the driver')).toMatchObject({ kind: 'club', club: { name: 'Driver' } })
    expect(told('I\u2019m in the deep rough')).toEqual({ kind: 'lie', lies: ['deepRough'] })
    expect(told('it\u2019s in the rough')).toMatchObject({ lies: ['lightRough', 'deepRough'] })
    expect(told('ball is above my feet')).toMatchObject({ kind: 'lie', stance: 'above' })
    expect(told('Pulled my 7 iron left into the water')).toMatchObject({ kind: 'note' })
    expect(told('Note: wind was swirling')).toMatchObject({ kind: 'note', note: 'Wind was swirling' })
  })
  it('leaves questions and small talk alone', () => {
    for (const t of ['what should I hit from 150', 'should I use my 7 iron?', 'How far do I need to carry the water', 'what if my ball is in deep rough', 'My distances', 'Pre-shot routine', 'I keep hitting it left', 'nice day', 'What club for 150?']) expect(told(t), t).toBeUndefined()
    for (const q of [...suggestedQuestions(data(), live()), ...suggestedQuestions(data())]) expect(told(q), q).toBeUndefined()
  })
  it('turns number words into digits', () => {
    expect(plainWords('One fifty-five')).toBe('155')
    expect(plainWords('a hundred and forty yards')).toBe('140 yards')
    expect(plainWords('that one')).toBe('that one')
    expect(yesNo('Yes please')).toBe(true)
    expect(yesNo('no')).toBe(false)
    expect(yesNo('maybe')).toBeUndefined()
  })
  it('keeps the answers in step with the score', () => {
    const h = course.nines[0].holes[0]
    // On in four with no putts missed the green, so the chip-in is an up and down.
    expect(tidyScore({ strokes: 4, putts: 0, firstPutt: 5 }, h, {})).toEqual({ strokes: 4, putts: 0, upDown: true })
  })
})

describe('caddy personalities', () => {
  const moments: Moment[] = ['call', 'answer', 'unsure', 'trouble', 'good']
  it('never changes the advice, and adds no numbers of its own', () => {
    const text = '7 Iron. Plays like 152 yd. Aim 6 yd left of the middle.'
    for (const [p] of PERSONAS) for (const m of moments) for (let i = 0; i < 12; i++) {
      const said = inStyle(p, m, text, `k${i}`)
      expect(said).toContain(text)
      expect(said.replace(text, '')).not.toMatch(/\d|\b(?:iron|wood|wedge|driver|yards?)\b/i)
      expect(inStyle(p, m, text, `k${i}`)).toBe(said)
    }
    expect(inStyle(undefined, 'call', text)).toBe(text)
    expect(manner(undefined, 'call', 'x')).toEqual({})
  })
  it('gives the same answer in every style', () => {
    const plain = ask('what should I hit', live())
    for (const [p] of PERSONAS) expect(askCaddy('what should I hit', data({ settings: { ...defaults().settings, persona: p } }), undefined, live())).toEqual(plain)
  })
  it('keeps the setting, and drops one it doesn\u2019t know', () => {
    const d = defaults()
    expect(sanitize({ ...d, settings: { ...d.settings, persona: 'tour' } }).data.settings.persona).toBe('tour')
    expect(sanitize({ ...d, settings: { ...d.settings, persona: 'pirate' } }).data.settings.persona).toBeUndefined()
  })
})

describe('listening', () => {
  type Handler = ((e: unknown) => void) | null
  class Fake {
    static last: Fake
    onresult: Handler = null
    onerror: Handler = null
    onend: (() => void) | null = null
    constructor() { Fake.last = this }
    start() {}
    stop() {}
    abort() {}
    say(t: string) { this.onresult?.({ results: [[{ transcript: t }]] }) }
  }
  const run = async () => {
    vi.useFakeTimers()
    vi.stubGlobal('webkitSpeechRecognition', Fake)
    vi.resetModules()
    const { listen } = await import('../platform/listen')
    const on = { words: vi.fn(), done: vi.fn(), trouble: vi.fn() }
    listen(on)
    return on
  }
  const over = () => { vi.useRealTimers(); vi.unstubAllGlobals() }
  it('finishes after a pause, once', async () => {
    const on = await run()
    Fake.last.say('I made a five')
    vi.advanceTimersByTime(2000)
    Fake.last.onend?.()
    expect(on.done.mock.calls).toEqual([['I made a five']])
    expect(on.trouble).not.toHaveBeenCalled()
    over()
  })
  it('gives up when the phone never answers', async () => {
    const on = await run()
    vi.advanceTimersByTime(8100)
    expect(on.trouble.mock.calls).toEqual([['silent']])
    over()
  })
  it('says why when it isn\u2019t allowed', async () => {
    const on = await run()
    Fake.last.onerror?.({ error: 'not-allowed' })
    Fake.last.onend?.()
    expect(on.trouble.mock.calls).toEqual([['denied']])
    over()
  })
  it('says so when the phone can\u2019t listen at all', async () => {
    const { listen } = await import('../platform/listen')
    const on = { words: vi.fn(), done: vi.fn(), trouble: vi.fn() }
    expect(listen(on)).toBeUndefined()
    expect(on.trouble.mock.calls).toEqual([['unavailable']])
  })
})
