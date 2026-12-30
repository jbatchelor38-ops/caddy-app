import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ToNatural } from '../platform/natural/natural.worker'

const h = vi.hoisted(() => ({ state: 'ready', removed: 0 }))
vi.mock('../platform/natural/pack', () => ({
  NATURAL_CACHE: 'c', NATURAL_FILES: [], keptAs: () => '', checkNatural: async () => {}, naturalState: () => h.state, removeNatural: async () => { h.removed++ },
}))

/** A stand-in for the thread that works out the sound. */
class FakeWorker {
  static all: FakeWorker[] = []
  sent: ToNatural[] = []
  gone = false
  onmessage?: (e: { data: unknown }) => void
  constructor() { FakeWorker.all.push(this) }
  postMessage(m: ToNatural) { this.sent.push(m) }
  terminate() { this.gone = true }
  says = () => this.sent.filter((m) => m.do === 'say')
  piece(index: number, seconds = 1) {
    this.onmessage?.({ data: { is: 'piece', job: this.says()[this.says().length - 1].job, index, sound: new Float32Array(44100 * seconds), pace: 0.4 } })
  }
  tell(data: unknown) { this.onmessage?.({ data }) }
}
/** A speaker with a clock that runs with the fake timers. */
let allowed = true
const played: { at: number; seconds: number; stopped: boolean }[] = []
class FakeContext {
  static last: FakeContext
  state = 'suspended'
  onstatechange: (() => void) | null = null
  destination = {}
  get currentTime() { return Date.now() / 1000 }
  resume = async () => { if (allowed) this.state = 'running' }
  suspend = async () => { this.state = 'suspended' }
  close = async () => { this.state = 'closed' }
  constructor() { FakeContext.last = this }
  createBuffer = (_c: number, n: number, rate: number) => ({ duration: n / rate, copyToChannel: () => {} })
  createBufferSource() {
    let t: ReturnType<typeof setTimeout>
    const p = { at: 0, seconds: 0, stopped: false }
    const node = {
      buffer: undefined as undefined | { duration: number }, onended: null as null | (() => void), connect: () => {},
      start: (at: number) => {
        Object.assign(p, { at, seconds: node.buffer!.duration })
        played.push(p)
        t = setTimeout(() => node.onended?.(), (at + p.seconds) * 1000 - Date.now())
      },
      stop: () => { p.stopped = true; clearTimeout(t) },
    }
    return node
  }
}

let n: typeof import('../platform/natural/natural')
beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.stubGlobal('Worker', FakeWorker)
  vi.stubGlobal('AudioContext', FakeContext)
  FakeWorker.all = []
  played.length = 0
  allowed = true
  h.state = 'ready'
  h.removed = 0
  n = await import('../platform/natural/natural')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const say = (text: string) => {
  const got = { ends: 0, left: [] as string[] }
  n.sayNatural(text, { voice: 'james', speed: 1, onEnd: () => { got.ends++ }, onFail: (l) => { got.left.push(l) } })
  return got
}
const w = () => FakeWorker.all[FakeWorker.all.length - 1]

describe('talking with the natural voice', () => {
  it('gives way while it is still opening, never once it is open or has something to say', () => {
    n.warmNatural()
    n.putOffNatural()
    expect(FakeWorker.all[0].gone).toBe(true)
    n.warmNatural()
    FakeWorker.all[1].tell({ is: 'ready' })
    n.putOffNatural()
    expect(FakeWorker.all[1].gone).toBe(false)
  })
  it('keeps opening when there is something to say', () => {
    n.sayNatural('Hit your 5 Iron.', { voice: 'marcus' as never, speed: 1, onEnd: () => {}, onFail: () => {} })
    n.putOffNatural()
    expect(FakeWorker.all[0].gone).toBe(false)
  })
  it('lets go of the speaker when the phone locks, and talks again after', async () => {
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    vi.stubGlobal('document', doc)
    vi.resetModules()
    n = await import('../platform/natural/natural')
    n.primeNatural()
    await vi.advanceTimersByTimeAsync(10)
    const old = FakeContext.last
    doc.visibilityState = 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(10)
    expect(old.state).toBe('closed')
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    const got = say('Yes.')
    w().piece(0)
    await vi.advanceTimersByTimeAsync(1500)
    expect(got).toEqual({ ends: 1, left: [] })
    expect(FakeContext.last).not.toBe(old)
  })
  it('keeps out of the way of the microphone', async () => {
    n.primeNatural()
    await vi.advanceTimersByTimeAsync(10)
    // The tap opens the speaker, but doesn't start the heavy work.
    expect(FakeContext.last.state).toBe('running')
    expect(FakeWorker.all).toHaveLength(0)
    n.pauseSound()
    await vi.advanceTimersByTimeAsync(10)
    expect(FakeContext.last.state).toBe('suspended')
    const got = say('Yes.')
    w().piece(0)
    await vi.advanceTimersByTimeAsync(1500)
    expect(got).toEqual({ ends: 1, left: [] })
    await vi.advanceTimersByTimeAsync(1000)
    expect(FakeContext.last.state).toBe('suspended')
  })
  it('plays each sentence as it is ready, in order, and ends once', async () => {
    const got = say('5 Iron. 178 yards.')
    expect(w().says()[0]).toMatchObject({ pieces: ['five Iron.', 'one seventy-eight yards.'], voice: 6 })
    w().piece(0)
    await vi.advanceTimersByTimeAsync(300)
    expect(played).toHaveLength(1)
    w().piece(1)
    expect(played[1].at).toBeGreaterThan(played[0].at + played[0].seconds)
    expect(got.ends).toBe(0)
    await vi.advanceTimersByTimeAsync(3000)
    expect(got).toEqual({ ends: 1, left: [] })
    expect(n.naturalBusy()).toBe(false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(got.ends).toBe(1)
  })
  it('has what it said before ready at once', async () => {
    say('5 Iron.')
    w().piece(0)
    await vi.advanceTimersByTimeAsync(2000)
    const again = say('5 Iron. Low risk.')
    await vi.advanceTimersByTimeAsync(50)
    expect(played).toHaveLength(2)
    expect(w().says()[1]).toMatchObject({ pieces: ['Low risk.'] })
    w().piece(0)
    await vi.advanceTimersByTimeAsync(5000)
    expect(again.ends).toBe(1)
  })
  it('hands over only what is left when it gets stuck partway', async () => {
    const got = say('5 Iron. Aim left. Low risk.')
    w().tell({ is: 'ready' })
    w().piece(0)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(got).toEqual({ ends: 0, left: ['Aim left. Low risk.'] })
    w().piece(1)
    expect(played).toHaveLength(1)
  })
  it('hands it all over when the phone will not play sound', async () => {
    allowed = false
    const got = say('5 Iron.')
    w().piece(0)
    await vi.advanceTimersByTimeAsync(3000)
    expect(got.left).toEqual(['five Iron.'])
    expect(played).toHaveLength(0)
  })
  it('stops at once, and a late sentence stays quiet', async () => {
    const got = say('5 Iron. Aim left.')
    w().piece(0)
    await vi.advanceTimersByTimeAsync(200)
    n.stopNatural()
    expect(played[0].stopped).toBe(true)
    expect(w().sent[w().sent.length - 1]).toEqual({ do: 'stop' })
    w().tell({ is: 'piece', job: 1, index: 1, sound: new Float32Array(10), pace: 1 })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(played).toHaveLength(1)
    expect(got).toEqual({ ends: 1, left: [] })
  })
  it('lets a damaged download go, and hands over', async () => {
    const got = say('5 Iron.')
    w().tell({ is: 'broken', why: 'pack-missing' })
    expect(got.left).toEqual(['five Iron.'])
    expect(h.removed).toBe(1)
    expect(FakeWorker.all[0].gone).toBe(true)
  })
  it('can tell when the phone closed the app on it, once', async () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) })
    n.warmNatural()
    expect(n.closedOnIt()).toBe(true)
    expect(n.closedOnIt()).toBe(false)
    n.warmNatural()
    say('5 Iron.')
    w().piece(0)
    await vi.advanceTimersByTimeAsync(200_000)
    expect(w().gone).toBe(true)
    expect(n.closedOnIt()).toBe(false)
  })
  it('gives its memory back after a while', async () => {
    say('5 Iron.')
    w().piece(0)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(w().gone).toBe(false)
    await vi.advanceTimersByTimeAsync(200_000)
    expect(w().gone).toBe(true)
  })
})
