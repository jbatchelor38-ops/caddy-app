import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultBag } from '../domain/bag'
import { MOST_MISSES, nextTurn, sayShort, startTalk } from '../domain/conversation'
import type { Talk } from '../domain/conversation'
import { readTold } from '../domain/spoken'
import { voicePhrases } from '../domain/voicePhrases'
import type { Course, Round } from '../domain/types'
import { askCaddy } from '../state/ask'
import type { CaddyAnswer, Intent } from '../state/ask'
import type { LiveHole, Tried } from '../state/askLive'
import { defaults } from '../state/data'
import type { AppData } from '../state/data'
import { wantsOut } from '../state/followUp'

// Made-up data only.
const nine = (name: string) => ({ name, holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: 4, handicap: i + 1, yards: { White: 350 }, green: {} })) })
const course: Course = { id: 'c1', name: 'Made-up Links', center: [-100, 40], tees: ['White'], updatedAt: 1, nines: [nine('Oaks'), nine('Elms')] }
const bag = defaultBag()
const data = (over: Partial<AppData> = {}): AppData => ({ ...defaults(), courses: [course], bag, ...over })
const holes = course.nines.flatMap((n) => n.holes)
const id = (n: string) => bag.find((c) => c.name === n)!.id
const tried = (club: string, over: Partial<Tried> = {}): Tried => {
  const carries = bag.find((c) => c.name === club)!.carry
  return { club, approach: true, carries, toGreen: 152, risk: 'low', reasons: [], finds: false, aim: 'Aim at the middle of the green.', ...over }
}
const live = (over: Partial<LiveHole> = {}): LiveHole => ({
  hole: 5, name: 'Oaks 5', par: 4, onTee: false, roundId: 'r1',
  order: [0, 1].flatMap((n) => course.nines[n].holes.map((h) => ({ courseId: 'c1', nine: n, number: h.number }))),
  holes, scores: holes.map(() => ({})), target: false,
  to: { front: 140, middle: 152, back: 165 }, playsLike: 160, wind: '10 mph into you',
  call: { play: 'hit your 7 Iron', club: '7 Iron', why: 'Aim at the middle of the green. There\u2019s water short.', approach: true, putt: false },
  options: [
    { kind: 'safe', club: '9 Iron', approach: false, risk: 'low', reasons: [], why: 'Short of the water.', leaves: 40 },
    { kind: 'recommended', club: '7 Iron', approach: true, risk: 'some', reasons: ['it clears the water by about 15 yd'], why: 'Closest.' },
  ],
  hazards: [{ kind: 'water', label: 'Water across', side: 'across', reach: 120, clear: 135 }],
  clubs: [{ name: '6 Iron', carry: 165 }, { name: '7 Iron', carry: 155 }, { name: '8 Iron', carry: 145 }],
  ifLie: (l) => ({ play: l === 'deepRough' ? 'hit your 8 Iron' : 'hit your 7 Iron' }),
  tryClub: (n) => tried(n, n === '8 Iron' ? { risk: 'high', reasons: ['it only just clears the water'] } : n === '3 Wood' ? { unsuited: true } : {}),
  layUp: (leave) => tried('9 Iron', { approach: false, leaves: leave ?? 40 }),
  ...over,
})

/** A whole conversation, each question following the last answer. */
function talk(qs: string[], l: LiveHole | undefined = live(), d = data()): CaddyAnswer[] {
  let before: Intent | undefined
  return qs.map((q) => {
    const a = askCaddy(q, d, undefined, l, before)
    before = a.about
    return a
  })
}
const last = (...qs: string[]) => talk(qs).at(-1)!
const all = (a: CaddyAnswer) => [a.text, ...(a.lines ?? [])].join(' ')

describe('follow-ups on the shot in front of you', () => {
  it.each(['what if I lay up', 'what about laying up', 'what if I lay up instead?', 'okay what if i just lay up'])('%s', (q) => {
    const a = last('what should I hit', q)
    expect(a.text).toBe('Lay up with your 9 Iron, leaving about 40 yd.')
    expect(all(a)).toContain('My call is still your 7 Iron')
  })
  it('lays up to a number you like', () => {
    expect(last('what should i hit', 'what if i lay up to a hundred').text).toContain('leaving about 100 yd')
    expect(talk(['what if i lay up to 100'], live({ layUp: () => tried('9 Iron', { approach: false, leaves: 60 }) }))[0].lines?.[0]).toContain('closest a full swing gets')
  })
  it('says so first when laying up is the riskier play', () => {
    const l = live({ options: [{ kind: 'recommended', club: 'Driver', approach: false, risk: 'low', reasons: [], why: '' }], layUp: () => tried('3 Wood', { approach: false, risk: 'some', leaves: 110 }) })
    expect(talk(['what if I lay up'], l)[0].lines?.[0]).toBe('My call is still your Driver, low risk.')
  })
  it('keeps the same lay-up when you ask what it leaves', () => {
    expect(last('what if I lay up to 100', 'what does that leave me').text).toBe('Your 9 Iron leaves about 100 yd.')
  })
  it('tries another club, from the shot\u2019s own numbers', () => {
    expect(last('what should I hit', 'what about the 6 iron').text).toBe('It goes long. Your 6 Iron carries about 165 yd here, 13 yd past the middle.')
    expect(last('what should I hit', 'what about my eight iron').text).toMatch(/^I wouldn\u2019t\./)
    expect(last('what should I hit', 'seven iron').text).toMatch(/^That\u2019s my call too\./)
    expect(last('what should I hit', 'why not the 9 iron').text).toMatch(/^It comes up short\./)
    expect(last('what should I hit', 'what about the 3 wood').lines?.[0]).toContain('isn\u2019t a club for this shot')
    expect(last('should I hit my 6 iron').text).toContain('6 Iron carries')
  })
  it('goes on about that club', () => {
    expect(last('what should I hit', 'what about the 8 iron', 'is that safe').text).toBe('High risk: it only just clears the water.')
    expect(last('what should I hit', 'what about the 8 iron', 'why').lines).toContain('High risk: it only just clears the water.')
    expect(last('what should I hit', 'what about the 8 iron', 'how far do i hit it').text).toContain('Your 8 Iron carries')
    expect(last('what should I hit', 'where should I aim').text).toBe('Aim at the middle of the green.')
  })
  it('gives the reasons, and says it again', () => {
    expect(last('what should I hit', 'why?').text).toBe('There\u2019s water short.')
    expect(last('what should I hit', 'tell me more').lines).toEqual(['Aim at the middle of the green.'])
    expect(last('what should I hit', 'say that again').text).toBe(last('what should I hit').text)
    expect(last('what should I hit', 'why', 'say that again', 'what about the back').text).toBe('165 yd to the back.')
  })
  it('moves between yardages, trouble and lies', () => {
    expect(last('how far to the middle', 'and the back').text).toBe('165 yd to the back.')
    expect(last('what should I hit', 'what about the water').text).toContain('135 yd to carry the water')
    expect(last('what should I hit', 'what about from the deep rough').text).toBe('From deep rough, hit your 8 Iron.')
    expect(last('what should I hit', 'too risky').text).toBe('Your 9 Iron, leaving about 40 yd.')
  })
  it('works the answer out again for where you are now', () => {
    const before = askCaddy('what should I hit', data(), undefined, live()).about
    const moved = live({ to: { middle: 90 }, playsLike: undefined, call: { play: 'hit your SW', club: 'SW', why: '', approach: true, putt: false } })
    expect(askCaddy('say that again', data(), undefined, moved, before).text).toBe('SW. 90 yd to the green.')
  })
  it('says what\u2019s missing, never a guess', () => {
    const l = live({ blocked: 'Waiting for GPS.', call: undefined, options: [], to: {}, tryClub: () => undefined, layUp: () => undefined })
    for (const q of ['what if I lay up', 'what about the 6 iron', 'where should I aim', 'why']) expect(talk(['what should I hit', q], l)[1].text, q).toContain('Waiting for GPS.')
  })
  it('knows when a lay-up makes no sense', () => {
    expect(talk(['what if I lay up'], live({ onTee: true, par: 3 }))[0].text).toContain('Not on a par 3')
    expect(talk(['what if I lay up'], live({ layUp: () => undefined }))[0].text).toContain('no lay-up that makes sense')
  })
})

describe('follow-ups about your game', () => {
  const at = (...qs: string[]) => {
    let before: Intent | undefined
    let a!: CaddyAnswer
    for (const q of qs) {
      a = askCaddy(q, data(), undefined, undefined, before)
      before = a.about
    }
    return a
  }
  it('changes the number, the club or the hole', () => {
    expect(at('what club for 150', 'what about 180').about).toEqual({ kind: 'club', yards: 180 })
    expect(at('what club for 150', 'what about from the rough').about).toMatchObject({ kind: 'club', yards: 150, lies: ['lightRough', 'deepRough'] })
    expect(at('how far do I hit my 7 iron', 'what about the 8 iron').about).toEqual({ kind: 'clubDistance', clubId: id('8 Iron') })
    expect(at('how do I play Oaks 5', 'what about the next one').about).toMatchObject({ kind: 'hole', hole: 6, nine: 0 })
    expect(at('how do I play Oaks 5', 'how have I played it').about).toMatchObject({ kind: 'holeHistory', at: { hole: 5 } })
    expect(at('what should I hit', 'one fifty').about).toEqual({ kind: 'club', yards: 150 })
  })
  it('leaves a new question alone', () => {
    for (const q of ['What should I practice?', 'What\u2019s my handicap?', 'What club for 150?', 'How do I play Elms 3?', 'How am I doing?', 'what is the capital of France']) {
      const fresh = askCaddy(q, data(), undefined, live())
      expect(askCaddy(q, data(), undefined, live(), { kind: 'now' }), q).toEqual(fresh)
    }
  })
  it('makes nothing of a follow-up to nothing', () => {
    for (const q of ['why', 'say that again', 'tell me more']) expect(at(q).unsure, q).toBe(true)
  })
})

describe('Tournament Mode', () => {
  const round: Round = { id: 'r1', courseId: 'c1', courseName: 'Made-up Links', nineOrder: [0, 1], tee: 'White', startedAt: 1, current: 4, scores: holes.map(() => ({})), tournament: true }
  const l = live({ tournament: true })
  const befores: Intent[] = [{ kind: 'now' }, { kind: 'withClub', clubId: id('7 Iron') }, { kind: 'layUp', leave: 100 }, { kind: 'safest' }, { kind: 'more', of: { kind: 'now' } }, { kind: 'club', yards: 150 }]
  const qs = ['what if I lay up', 'what about the 6 iron', 'should I hit my 6 iron', 'why', 'tell me more', 'say that again', 'where should I aim', 'is that safe', 'what does that leave me', 'something safer', 'what about 180', 'how far do I hit it']
  it('gives no advice to a follow-up, even about an answer from before it was on', () => {
    for (const before of befores) for (const q of qs) for (const at of [l, undefined]) {
      const t = all(askCaddy(q, data({ rounds: [round], activeRoundId: 'r1' }), undefined, at, before))
      expect(t, `${before.kind}: ${q}`).not.toMatch(/\b(iron|wood|hybrid|wedge|driver)\b|aim at|plays like|160/i)
    }
  })
  it('still measures one distance after another', () => {
    expect(talk(['how far to the middle', 'and the back'], l)[1].text).toBe('165 yd to the back.')
  })
})

describe('whose turn it is', () => {
  it('ends after misses in a row, not after misses here and there', () => {
    let t: Talk | undefined = startTalk()
    for (let i = 0; i < 10; i++) {
      t = nextTurn(t!, 'missed')
      expect(t).toEqual({ misses: 1, auto: true })
      t = nextTurn(t!, 'answered')
      expect(t).toEqual({ misses: 0, auto: true })
    }
    for (let i = 0; i < MOST_MISSES; i++) t = t && nextTurn(t, 'missed')
    expect(t).toBeUndefined()
    expect(nextTurn(startTalk(), 'finished')).toBeUndefined()
  })
  it('hears that you\u2019re done, and not in a real question or score', () => {
    for (const q of ['Thanks', 'that\u2019s all', 'okay thank you', 'no that\u2019s it thanks', 'I\u2019m good', 'got it thanks', 'stop listening']) expect(wantsOut(q), q).toBe(true)
    for (const q of ['yes', 'no', 'a five', 'that\u2019s a five', 'what else', 'is that all carry', 'good drive', 'that was good']) expect(wantsOut(q), q).toBe(false)
  })
  it('never takes a follow-up for a note', () => {
    for (const q of ['what if I lay up', 'why is that', 'tell me more', 'say that again', 'what about the six iron', 'and the back', 'something safer', 'too risky', 'what does that leave me', 'where should I aim']) expect(readTold(q, { bag }), q).toBeUndefined()
  })
  it('can hear every word of them', () => {
    const words = new Set(voicePhrases().flatMap((p) => p.split(' ')))
    for (const q of ['what if i lay up to a hundred', 'why is that', 'tell me more', 'say that again', 'what about the six iron', 'and the back', 'something safer', 'too risky', 'what does that leave me', 'where should i aim', 'is that safe', 'that\'s all thanks', 'stop listening']) {
      for (const w of q.split(' ')) expect(words.has(w), w).toBe(true)
    }
    expect(voicePhrases().length).toBeLessThan(25_000)
  })
  it('reads out the answer and one reason, and more when asked', () => {
    const a = { text: '7 Iron.', lines: ['One.', 'Two.'] }
    expect(sayShort(a)).toBe('7 Iron. One.')
    expect(sayShort(a, { brief: true })).toBe('7 Iron.')
    expect(sayShort(a, { whole: true })).toBe('7 Iron. One. Two.')
    expect(sayShort({ text: 'Your carries:', lines: ['A.', 'B.', 'C.', 'D.'] })).toBe('Your carries: A. B. C. The rest is on the screen.')
    expect(sayShort({ text: 'I\u2019m not sure. Did you mean one of these?', unsure: true, follow: ['My distances'] })).toBe('I\u2019m not sure. Did you mean \u201cMy distances\u201d')
  })
})

describe('speaking, then your turn', () => {
  let s: { speaking: boolean; pending: boolean; speak: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn>; getVoices: () => [] }
  let u: { onend?: () => void; onerror?: () => void }
  let speech: typeof import('../platform/speech')
  beforeEach(async () => {
    vi.useFakeTimers()
    s = { speaking: false, pending: false, speak: vi.fn((x) => { u = x; s.speaking = true }), cancel: vi.fn(() => { s.speaking = false }), getVoices: () => [] }
    vi.stubGlobal('window', { speechSynthesis: s })
    vi.stubGlobal('SpeechSynthesisUtterance', class {})
    vi.resetModules()
    speech = await import('../platform/speech')
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it('carries on once when it finishes', () => {
    const then = vi.fn()
    speech.speakThen('hi', then)
    u.onend?.()
    u.onerror?.()
    vi.advanceTimersByTime(60_000)
    expect(then).toHaveBeenCalledTimes(1)
  })
  it('carries on when the phone forgets to say it finished, or never does', () => {
    const then = vi.fn()
    speech.speakThen('hi', then)
    s.speaking = false
    vi.advanceTimersByTime(3000)
    expect(then).toHaveBeenCalledTimes(1)
    const stuck = vi.fn()
    speech.speakThen('hi', stuck)
    vi.advanceTimersByTime(6000)
    expect(stuck).toHaveBeenCalledTimes(1)
  })
  it('does nothing more once called off', () => {
    const then = vi.fn()
    const stop = speech.speakThen('hi', then)
    stop()
    u.onerror?.()
    vi.advanceTimersByTime(60_000)
    expect(then).not.toHaveBeenCalled()
  })
  it('carries on when the phone can\u2019t speak at all', () => {
    vi.stubGlobal('window', {})
    const then = vi.fn()
    speech.speakThen('hi', then)
    vi.advanceTimersByTime(1)
    expect(then).toHaveBeenCalledTimes(1)
  })
})
