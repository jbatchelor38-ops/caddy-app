import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EngineTask, OnEngine, SpeechEngine } from '../platform/voice/engine'
import type { MicProblem } from '../platform/voice/mic'

/** A stand-in microphone that says how many are open at once. */
const h = vi.hoisted(() => ({
  mics: [] as { sound: (l: number) => void; problem: (p: MicProblem) => void; open: () => void; closed: boolean }[],
}))
vi.mock('../platform/voice/mic', () => ({
  openMic: (on: { sound: (s: Float32Array, l: number) => void; problem: (p: MicProblem, d: string) => void }, opened: (m: unknown) => void) => {
    const m = {
      closed: false,
      sound: (l: number) => m.closed || on.sound(new Float32Array(8), l),
      problem: (p: MicProblem) => { m.closed = true; on.problem(p, '') },
      open: () => m.closed || opened({ rate: 48000, stream: {}, close }),
    }
    const close = () => { m.closed = true }
    h.mics.push(m)
    return { close }
  },
}))

let doc: EventTarget & { visibilityState: string }
let tasks: { on: OnEngine; finished: boolean; dropped: boolean }[]
let isReady = true
const engine: SpeechEngine = {
  warm: () => {},
  ready: () => isReady,
  rest: () => {},
  task: (_o, on): EngineTask => {
    const t = { on, finished: false, dropped: false }
    tasks.push(t)
    return { sound: () => {}, finish: () => { t.finished = true }, drop: () => { t.dropped = true } }
  },
}

let v: typeof import('../platform/voice/voice')
let log: typeof import('../platform/voice/log')
beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  // A page is never zero milliseconds old when you tap.
  vi.advanceTimersByTime(1000)
  h.mics.length = 0
  tasks = []
  isReady = true
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  vi.stubGlobal('document', doc)
  v = await import('../platform/voice/voice')
  log = await import('../platform/voice/log')
  v.useEngine(engine)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const openCount = () => h.mics.filter((m) => !m.closed).length
function ask(over: Partial<Parameters<typeof v.startVoice>[0]> = {}) {
  const got = { stages: [] as string[], done: [] as string[], trouble: [] as string[] }
  const s = v.startVoice({
    feature: 'ask', phrases: ['five'], handsFree: true,
    ...over,
    on: { stage: (x) => got.stages.push(x), done: (r) => got.done.push(r.text), trouble: (w) => got.trouble.push(w) },
  })
  return { s, got, mic: h.mics[h.mics.length - 1] }
}
/** Someone speaks, then stops. */
async function sayIt(a: ReturnType<typeof ask>, words: string) {
  a.mic.open()
  a.mic.sound(0.05)
  a.mic.sound(0.7)
  const t = tasks[tasks.length - 1]
  t.on.words(words)
  await vi.advanceTimersByTimeAsync(1600)
  expect(t.finished).toBe(true)
  t.on.final(words)
  await vi.advanceTimersByTimeAsync(1)
}

describe('listening', () => {
  it('works 25 times in a row with no wait, one microphone at a time', async () => {
    for (let i = 0; i < 25; i++) {
      const a = ask()
      expect(openCount()).toBe(1)
      await sayIt(a, `score ${i}`)
      expect(a.got).toEqual({ stages: ['opening', 'listening', 'working'], done: [`Score ${i}`], trouble: [] })
      expect(openCount()).toBe(0)
    }
  })
  it('says Listening only once sound arrives', () => {
    const a = ask()
    expect(a.got.stages).toEqual(['opening'])
    a.mic.open()
    expect(a.got.stages).toEqual(['opening'])
    a.mic.sound(0.05)
    expect(a.got.stages).toEqual(['opening', 'listening'])
  })
  it('lets go of the microphone at once when canceled, 20 times over', async () => {
    for (let i = 0; i < 20; i++) {
      const a = ask()
      if (i % 2) a.mic.open()
      a.s.cancel()
      expect(openCount()).toBe(0)
      a.mic.sound(0.9)
      expect(a.got.done).toEqual([])
      expect(a.got.trouble).toEqual([])
    }
    await sayIt(ask(), 'still works')
  })
  it('gives the microphone to whoever asked last', async () => {
    const note = ask({ feature: 'note', handsFree: false })
    note.mic.open()
    note.mic.sound(0.5)
    const score = ask()
    expect(note.got.trouble).toEqual(['replaced'])
    expect(openCount()).toBe(1)
    await sayIt(score, 'a five')
    expect(score.got.done).toEqual(['A five'])
  })
  it('never starts itself again after trouble', async () => {
    for (const p of ['denied', 'busy', 'no-mic', 'no-sound', 'interrupted'] as const) {
      const n = h.mics.length
      const a = ask()
      a.mic.problem(p)
      expect(a.got.trouble).toEqual([p])
      await vi.advanceTimersByTimeAsync(300_000)
      expect(h.mics.length).toBe(n + 1)
      expect(openCount()).toBe(0)
    }
    await sayIt(ask(), 'fine again')
  })
  it('keeps what was said before an interruption', async () => {
    const a = ask()
    a.mic.open()
    a.mic.sound(0.7)
    tasks[0].on.words('bogey two putts')
    a.mic.problem('interrupted')
    tasks[0].on.final('bogey two putts')
    await vi.advanceTimersByTimeAsync(1)
    expect(a.got.done).toEqual(['Bogey two putts'])
  })
  it('stops when the app goes to the background, and works on return', async () => {
    const a = ask()
    a.mic.open()
    a.mic.sound(0.05)
    doc.visibilityState = 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(a.got.trouble).toEqual(['background'])
    expect(openCount()).toBe(0)
    doc.visibilityState = 'visible'
    await sayIt(ask(), 'back')
  })
  it('says it heard nothing after 8 quiet seconds', async () => {
    const a = ask()
    a.mic.open()
    a.mic.sound(0.02)
    await vi.advanceTimersByTimeAsync(8200)
    tasks[0].on.final('')
    await vi.advanceTimersByTimeAsync(1)
    expect(a.got.trouble).toEqual(['silent'])
  })
  it('recovers when the engine breaks or never answers', async () => {
    const a = ask()
    a.mic.open()
    a.mic.sound(0.7)
    tasks[0].on.broken('worker')
    expect(a.got.trouble).toEqual(['engine'])
    expect(openCount()).toBe(0)
    const b = ask()
    b.mic.open()
    b.mic.sound(0.7)
    b.s.stop()
    await vi.advanceTimersByTimeAsync(16_000)
    expect(b.got.trouble).toEqual(['engine'])
    await sayIt(ask(), 'fine')
  })
  it('hears you while the engine is still starting', async () => {
    isReady = false
    const a = ask()
    a.mic.open()
    a.mic.sound(0.05)
    a.mic.sound(0.8)
    await vi.advanceTimersByTimeAsync(1600)
    expect(a.got.stages.at(-1)).toBe('working')
    tasks[0].on.final('a six')
    await vi.advanceTimersByTimeAsync(1)
    expect(a.got.done).toEqual(['A six'])
  })
  it('stops by itself when someone keeps making noise', async () => {
    const a = ask()
    a.mic.open()
    for (let i = 0; i < 205; i++) {
      a.mic.sound(i % 2 ? 0.9 : 0.4)
      if (i % 10 === 0) tasks[0].on.words(`word ${i}`)
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(openCount()).toBe(0)
  })
  it('ends when you stop, even if someone farther away keeps talking', async () => {
    const a = ask()
    a.mic.open()
    for (let i = 0; i < 6; i++) {
      a.mic.sound(0.9)
      await vi.advanceTimersByTimeAsync(50)
    }
    tasks[0].on.words('a five')
    let n = 0
    while (!tasks[0].finished && n < 60) {
      a.mic.sound(0.6)
      if (n % 5 === 0) tasks[0].on.words(`a five ${n}`)
      await vi.advanceTimersByTimeAsync(50)
      n++
    }
    expect(n * 50).toBeGreaterThan(1300)
    expect(n * 50).toBeLessThan(2000)
  })
  it('lets the caddy talk only once the microphone is off', async () => {
    const a = ask()
    a.mic.open()
    let free = false
    void v.micFree().then(() => { free = true })
    await vi.advanceTimersByTimeAsync(1000)
    expect(free).toBe(false)
    a.s.cancel()
    await vi.advanceTimersByTimeAsync(250)
    expect(free).toBe(true)
  })
  it('keeps the words out of the report', async () => {
    await sayIt(ask(), 'secret birdie')
    vi.stubGlobal('navigator', { userAgent: 'test' })
    const r = log.voiceReport()
    expect(r).not.toContain('secret')
    expect(r).toContain('capturing')
    expect(r).toContain('2 words')
  })
})

describe('the phrase list', () => {
  it('covers every word of the brief\u2019s phrases and stays within reason', async () => {
    const { voicePhrases } = await import('../domain/voicePhrases')
    const list = voicePhrases({ clubs: ['Hybrid 22', 'Big Bertha'], places: ['Lakes'] })
    const words = new Set(list.flatMap((p) => p.split(' ')))
    const brief = 'i got a five with two putts bogey two putts missed the fairway left make that a six instead i hit the fairway and missed the green short add one penalty stroke change my last hole to a par i chunked that seven iron that was a good drive i topped my hybrid missed it right that was a punch shot hit it thin but it ended up on the green'
    for (const w of [...brief.split(' '), 'lakes', 'bertha']) expect(words.has(w), w).toBe(true)
    expect(list.length).toBeLessThan(25_000)
    expect(list.every((p) => p === '[unk]' || /^[a-z' ]+$/.test(p))).toBe(true)
  })
})
