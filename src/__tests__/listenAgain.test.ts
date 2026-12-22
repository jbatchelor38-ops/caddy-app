import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultBag } from '../domain/bag'
import { readTold } from '../domain/spoken'

/** An iPhone stand-in: a session cut with abort() leaves every later one deaf, as in WebKit bug 321436. */
let made: Phone[] = []
let spoken = 0
let deafUntilSpoken = false
class Phone {
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  onend: (() => void) | null = null
  started = false
  deaf = false
  constructor() { made.push(this) }
  start() {
    if (made.some((m) => m !== this && m.started)) throw new Error('still running')
    this.started = true
    this.deaf = deafUntilSpoken
  }
  stop() { setTimeout(() => { this.started = false; this.onend?.() }, 100) }
  abort() { deafUntilSpoken = true; this.started = false }
  say(t: string) { if (!this.deaf && this.started) this.onresult?.({ results: [[{ transcript: t }]] }) }
}
const setUp = async () => {
  const { listen } = await import('../platform/listen')
  return () => {
    const on = { ready: vi.fn(), words: vi.fn(), done: vi.fn(), trouble: vi.fn() }
    return { ...on, ear: listen(on) }
  }
}
beforeEach(() => {
  made = []
  spoken = 0
  deafUntilSpoken = false
  vi.useFakeTimers()
  vi.resetModules()
  vi.stubGlobal('webkitSpeechRecognition', Phone)
  vi.stubGlobal('SpeechSynthesisUtterance', class { onend?: () => void; volume = 1 })
  vi.stubGlobal('window', { speechSynthesis: { speak: (u: { onend?: () => void }) => { spoken++; deafUntilSpoken = false; setTimeout(() => u.onend?.(), 50) }, cancel() {} } })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const last = () => made[made.length - 1]

describe('the microphone, over and over', () => {
  it('hears you every time, not just the first', async () => {
    const go = await setUp()
    for (const words of ['five with two putts', 'how far to the middle', 'use my 7 iron']) {
      const on = go()
      await vi.advanceTimersByTimeAsync(1500)
      expect(on.ready).toHaveBeenCalledTimes(1)
      last().say(words)
      await vi.advanceTimersByTimeAsync(1900)
      expect(on.done.mock.calls).toEqual([[words]])
      expect(on.trouble).not.toHaveBeenCalled()
    }
    // The first starts at once, inside the tap; the rest go after a silent utterance.
    expect(spoken).toBe(2)
  })
  it('copes with a tap straight after the last one, and after Cancel', async () => {
    const go = await setUp()
    go().ear?.cancel()
    const on = go()
    await vi.advanceTimersByTimeAsync(300)
    last().say('a five')
    await vi.advanceTimersByTimeAsync(1900)
    expect(on.done).toHaveBeenCalledWith('a five')
  })
  it('tries once more when a session never hears a thing', async () => {
    const go = await setUp()
    go().ear?.cancel()
    await vi.advanceTimersByTimeAsync(500)
    const on = go()
    await vi.advanceTimersByTimeAsync(300)
    last().deaf = true
    const n = made.length
    await vi.advanceTimersByTimeAsync(4500)
    expect(made.length).toBe(n + 1)
    last().say('two putts')
    await vi.advanceTimersByTimeAsync(1900)
    expect(on.done).toHaveBeenCalledWith('two putts')
  })
  it('still gives up in the end, and starts nothing after Cancel', async () => {
    const go = await setUp()
    go().ear?.cancel()
    const on = go()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(on.trouble.mock.calls).toEqual([['silent']])
    const n = made.length
    go().ear?.cancel()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(made.length).toBe(n)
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
