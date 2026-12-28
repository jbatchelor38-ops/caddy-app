import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultBag } from '../domain/bag'
import { readTold, stitch } from '../domain/spoken'

/**
 * An iPhone on iOS 27, as in WebKit bug 321436: once the microphone has
 * been used, the next hears nothing until it has rested.
 */
let made: Phone[] = []
let spoken = 0
let cut = false
let phone = true
let endedAt = -Infinity
class Phone {
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  onend: (() => void) | null = null
  onaudiostart: (() => void) | null = null
  started = false
  deaf = false
  constructor() { made.push(this) }
  start() {
    if (made.some((m) => m !== this && m.started)) throw new Error('still running')
    this.started = true
    this.deaf = cut || (phone && Date.now() - endedAt < 100_000)
  }
  stop() { if (this.started) cut = true; setTimeout(() => this.finish(), 30) }
  abort() { throw new Error('never abort') }
  /** It ends by itself, a moment after you stop talking. */
  finish() { if (!this.started) return; this.started = false; endedAt = Date.now(); this.onend?.() }
  hear(t: string) { if (!this.deaf && this.started) this.onresult?.({ results: [[{ transcript: t }]] }) }
  say(t: string) { this.hear(t); setTimeout(() => this.finish(), 2500) }
}
const setUp = async (agent = 'iPhone') => {
  vi.stubGlobal('navigator', { userAgent: agent, maxTouchPoints: 5 })
  const m = await import('../platform/listen')
  return { ...m, go: () => {
    const on = { ready: vi.fn(), words: vi.fn(), done: vi.fn(), trouble: vi.fn() }
    return { ...on, ear: m.listen(on) }
  } }
}
beforeEach(() => {
  made = []
  spoken = 0
  cut = false
  phone = true
  endedAt = -Infinity
  const kept = new Map<string, string>()
  vi.useFakeTimers()
  vi.resetModules()
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) })
  vi.stubGlobal('webkitSpeechRecognition', Phone)
  vi.stubGlobal('SpeechSynthesisUtterance', class { onend?: () => void; volume = 1 })
  vi.stubGlobal('window', { speechSynthesis: { getVoices: () => [], speak: (u: { onend?: () => void }) => { spoken++; setTimeout(() => u.onend?.(), 1300) }, cancel() {} } })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const last = () => made[made.length - 1]
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('the microphone, over and over', () => {
  it('hears you hole after hole, and sends you to the keyboard in between', async () => {
    const { go, listeningRests } = await setUp()
    for (const words of ['five with two putts', 'how far to the middle', 'use my 7 iron', 'a four']) {
      expect(listeningRests()).toBe(false)
      const on = go()
      // Asked for isn't listening yet: it says so only once sound is coming in.
      expect(on.ready).not.toHaveBeenCalled()
      last().onaudiostart?.()
      expect(on.ready).toHaveBeenCalledTimes(1)
      last().say(words)
      expect(on.ready).toHaveBeenCalledTimes(1)
      await run(1900)
      expect(on.done.mock.calls).toEqual([[words]])
      expect(listeningRests()).toBe(true)
      await run(8 * 60_000)
    }
    expect(cut).toBe(false)
    // It never talks out loud on the course.
    expect(spoken).toBe(0)
  })
  it('remembers to rest after a reload, which doesn\u2019t clear the bug', async () => {
    const one = await setUp()
    one.go()
    last().say('a five')
    await run(4000)
    vi.resetModules()
    const two = await setUp()
    expect(two.listeningRests()).toBe(true)
    await run(121_000)
    expect(two.listeningRests()).toBe(false)
  })
  it('carries on with the same session after a quick Cancel', async () => {
    const { go, listeningRests } = await setUp()
    go().ear?.cancel()
    await run(1000)
    expect(listeningRests()).toBe(false)
    const on = go()
    expect(made.length).toBe(1)
    last().say('a five')
    await run(1900)
    expect(on.done).toHaveBeenCalledWith('a five')
    await run(6000)
    expect(cut).toBe(false)
  })
  it('never leaves the microphone on after Cancel, and hears nothing more', async () => {
    const { go } = await setUp()
    const on = go()
    on.ear?.cancel()
    last().hear('private')
    await run(6500)
    expect(last().started).toBe(false)
    expect(on.words).not.toHaveBeenCalled()
    expect(on.done).not.toHaveBeenCalled()
  })
  it('hands over to the keyboard for a while when the phone goes deaf, with no on and off', async () => {
    const { go, listeningRests } = await setUp()
    cut = true
    const on = go()
    await run(8500)
    expect(on.trouble.mock.calls).toEqual([['deaf']])
    expect(made.length).toBe(1)
    expect(last().started).toBe(false)
    expect(listeningRests()).toBe(true)
    await run(121_000)
    expect(listeningRests()).toBe(false)
  })
  it('listens again at once on other phones', async () => {
    const { go, listeningRests } = await setUp('Android')
    phone = false
    go()
    last().say('a five')
    await run(4000)
    cut = false
    expect(listeningRests()).toBe(false)
    const on = go()
    last().say('a four')
    await run(1900)
    expect(on.done).toHaveBeenCalledWith('a four')
  })
  it('keeps the first half when the phone starts its text over', async () => {
    const { go } = await setUp()
    const on = go()
    for (const t of ['5', '5 with', '5 with 2 putts', 'and', 'and one', 'and one penalty']) { last().hear(t); await run(300) }
    await run(1900)
    expect(on.done).toHaveBeenCalledWith('5 with 2 putts and one penalty')
  })
})

describe('putting the words back together', () => {
  const all = (...t: string[]) => { const h = t.reduce(stitch, { before: '', now: '' }); return `${h.before} ${h.now}`.trim() }
  it('takes corrections, and the whole sentence when it comes back', () => {
    expect(all('five', 'five width', 'five with two', 'five with two putts')).toBe('five with two putts')
    expect(all('5 with 2 putts', 'one penalty', '5 with 2 putts and 1 penalty')).toBe('5 with 2 putts and 1 penalty')
    expect(all('how far', 'how', 'how far is it')).toBe('how far is it')
  })
})

describe('a score with a penalty', () => {
  const told = (t: string) => readTold(t, { bag: defaultBag(), par: () => 4 })
  it.each(['5 with 2 putts and 1 penalty', 'Five with two putts and one penalty.', 'five with two putts and a penalty', '5 with two pots and one penalty', 'fine with two putts and one penalty', '5 with 2 putts one penalty', 'five two putts one penalty', '5 2 putts and one penalty', 'I had a five with two putts and one penalty', '5 with 2 putts and 1 penalty stroke', '5 width 2 putts and one penalty'])('%s', (t) => {
    expect(told(t)).toMatchObject({ kind: 'score', score: { strokes: 5, putts: 2, penalties: 1 }, check: [] })
  })
})

describe('what speech recognition writes for putts', () => {
  const told = (t: string) => readTold(t, { bag: defaultBag(), par: () => 4 })
  it.each(['Five with two pots', 'five with two puts', '5 with 2 putts', 'five with to pots', 'I made a five with two butts', '5 with two parts'])('%s', (t) => {
    expect(told(t)).toMatchObject({ kind: 'score', score: { strokes: 5, putts: 2 } })
  })
  it('one putt, and bogey spelled its own way', () => {
    expect(told('four with one pot')).toMatchObject({ score: { strokes: 4, putts: 1 } })
    expect(told('made a bogie with two puts')).toMatchObject({ score: { strokes: 5, putts: 2 } })
  })
  it('leaves other uses alone', () => {
    expect(told('put me down for a 5')).toMatchObject({ score: { strokes: 5 } })
    expect(told('put a 6 on hole 4')).not.toMatchObject({ score: { putts: expect.anything() } })
  })
})
