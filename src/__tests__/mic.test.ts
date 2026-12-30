import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A stand-in iPhone. `alive` says which audio contexts get any sound: a stuck
 * phone turns the microphone on, says "running", and hands over nothing.
 */
let alive: (rate: number, opened: number) => boolean
let contexts: Ctx[] = []
let tracks: { live: boolean; muted: boolean; readyState: string; stop: () => void; onmute?: () => void; onunmute?: () => void }[] = []
let refuse: (string | undefined)[] = []
let value = 0.2
let usual = 48_000
class Ctx {
  state = 'running'
  currentTime = 0
  destination = {}
  onstatechange: (() => void) | null = null
  audioWorklet = { addModule: async () => {} }
  sampleRate: number
  nth: number
  timer?: ReturnType<typeof setInterval>
  constructor(o?: { sampleRate: number }) {
    this.sampleRate = o?.sampleRate ?? usual
    contexts.push(this)
    this.nth = contexts.length
  }
  resume = async () => {}
  close = async () => { this.state = 'closed'; clearInterval(this.timer) }
  createMediaStreamSource = () => ({ connect: (n: Node) => {
    this.timer = setInterval(() => { if (alive(this.sampleRate, this.nth)) n.port.onmessage?.({ data: new Float32Array(2048).fill(value) }) }, 43)
    return n
  } })
}
class Node {
  port = { onmessage: null as null | ((e: { data: Float32Array }) => void) }
  connect() {}
  disconnect() {}
}

let mic: typeof import('../platform/voice/mic')
beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  contexts = []
  tracks = []
  refuse = []
  value = 0.2
  usual = 48_000
  alive = () => true
  vi.stubGlobal('AudioContext', Ctx)
  vi.stubGlobal('AudioWorkletNode', Node)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => {
    const no = refuse.shift()
    if (no) throw Object.assign(new Error(no), { name: no })
    const t = { live: true, muted: false, readyState: 'live', stop: () => { t.live = false; t.readyState = 'ended' } }
    tracks.push(t)
    return { getAudioTracks: () => [t], getTracks: () => [t] }
  } } })
  mic = await import('../platform/voice/mic')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const open = () => {
  const got = { rates: [] as number[], sounds: 0, problems: [] as string[] }
  const m = mic.openMic({ sound: () => { got.sounds++ }, problem: (p) => got.problems.push(p) }, (o) => got.rates.push(o.rate))
  return { got, m }
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const nothingLeftOn = () => tracks.every((t) => !t.live) && contexts.every((c) => c.state === 'closed')

describe('the microphone', () => {
  it('opens once, and lets go of everything', async () => {
    const { got, m } = open()
    await wait(500)
    expect(got).toMatchObject({ rates: [48_000], problems: [] })
    m.close()
    expect(contexts).toHaveLength(1)
    expect(nothingLeftOn()).toBe(true)
  })
  it('gets going by itself when it is on but no sound comes', async () => {
    alive = (rate) => rate !== 48_000
    const a = open()
    await wait(2200)
    expect(a.got).toMatchObject({ rates: [44_100], problems: [] })
    expect(a.got.sounds).toBeGreaterThan(0)
    // The microphone itself stayed on, and the stuck one is gone.
    expect(tracks).toHaveLength(1)
    expect(contexts[0].state).toBe('closed')
    a.m.close()
    // Next time there's no waiting for the stuck one.
    const b = open()
    await wait(200)
    expect(b.got.rates).toEqual([44_100])
    b.m.close()
    expect(nothingLeftOn()).toBe(true)
  })
  it('always tries a rate other than the stuck one', async () => {
    usual = 44_100
    alive = (rate) => rate !== 44_100
    const { got, m } = open()
    await wait(2200)
    expect(got.rates).toEqual([48_000])
    m.close()
  })
  // From a round on a real iPhone: after a lock, every new 48 kHz context said "running" on a live track and gave nothing.
  it('gets past a phone where every usual context is stuck, tap after tap', async () => {
    alive = (rate) => rate !== 48_000
    for (let i = 0; i < 6; i++) {
      const { got, m } = open()
      await wait(2200)
      expect(got).toMatchObject({ rates: [44_100], problems: [] })
      m.close()
    }
    expect(contexts.filter((c) => c.sampleRate === 48_000)).toHaveLength(1)
  })
  it('opens the microphone afresh on the last try', async () => {
    alive = (_r, nth) => nth === 3
    const { got, m } = open()
    await wait(4300)
    expect(got.rates).toEqual([16_000])
    expect(tracks.map((t) => t.live)).toEqual([false, true])
    m.close()
  })
  it('says so within seven seconds when nothing works, and is off', async () => {
    alive = () => false
    const { got } = open()
    await wait(7000)
    expect(got).toEqual({ rates: [], sounds: 0, problems: ['no-sound'] })
    expect(nothingLeftOn()).toBe(true)
    await wait(60_000)
    expect(contexts).toHaveLength(3)
  })
  it('does not count a sound module that never loads as listening', async () => {
    let n = 0
    vi.stubGlobal('AudioContext', class extends Ctx { audioWorklet = { addModule: () => (n++ ? Promise.resolve() : new Promise<void>(() => {})) } })
    const { got, m } = open()
    await wait(2200)
    expect(got.rates).toEqual([44_100])
    m.close()
  })
  it('stops when the sound stops partway through', async () => {
    const { got } = open()
    await wait(500)
    alive = () => false
    await wait(2700)
    expect(got.problems).toEqual(['interrupted'])
    expect(nothingLeftOn()).toBe(true)
  })
  it('treats quiet as quiet once it has heard something', async () => {
    const { got, m } = open()
    await wait(500)
    value = 0
    await wait(20_000)
    expect(got.problems).toEqual([])
    m.close()
  })
  it('tries again when the phone is still switching over, but not when you said no', async () => {
    refuse = ['InvalidStateError']
    const a = open()
    await wait(500)
    expect(a.got).toMatchObject({ problems: [] })
    expect(a.got.rates).toHaveLength(1)
    a.m.close()
    refuse = ['NotAllowedError']
    const b = open()
    await wait(500)
    expect(b.got.problems).toEqual(['denied'])
    expect(nothingLeftOn()).toBe(true)
  })
  it('lets go of a microphone that arrives after you called it off', async () => {
    const { m } = open()
    m.close()
    await wait(100)
    expect(nothingLeftOn()).toBe(true)
  })
  it('works all round: 150 times, sticking now and then', async () => {
    let heard = 0
    for (let i = 0; i < 150; i++) {
      const base = contexts.length
      alive = (_r, nth) => i % 7 !== 0 || nth > base + 1
      const { got, m } = open()
      await wait(2300)
      heard += got.rates.length
      m.close()
      expect(nothingLeftOn()).toBe(true)
      await wait(60_000)
    }
    expect(heard).toBe(150)
  })
})
