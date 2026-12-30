import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { WebLocationProvider } from '../platform/location'
import type { Fix, FixError } from '../platform/location'

/**
 * Stands in for iPhone location as WebKit's source describes it: every watch
 * and one-time request shares one stream from the phone, opened for the first
 * of them and closed only once all of them are gone. If that stream goes
 * quiet, a new request joins it and hears nothing either.
 */
class PhoneGps {
  streams = 0
  /** The stream open now is dead. A new one works. */
  silent = false
  /** No sky: even a new stream has nothing to say. */
  noSignal = false
  denied = false
  watches = 0
  private asks = new Map<number, { ok: PositionCallback; fail?: PositionErrorCallback | null; once: boolean; timer?: ReturnType<typeof setTimeout> }>()
  private next = 1
  private beat = setInterval(() => {
    if (!this.asks.size || this.silent || this.noSignal || this.denied || doc.visibilityState === 'hidden') return
    for (const [id, a] of [...this.asks]) {
      clearTimeout(a.timer)
      if (a.once) this.drop(id)
      a.ok({ coords: { longitude: -77, latitude: 34.7, accuracy: 5 }, timestamp: Date.now() } as GeolocationPosition)
    }
  }, 1000)

  private ask(ok: PositionCallback, fail: PositionErrorCallback | null | undefined, o: PositionOptions | undefined, once: boolean) {
    const id = this.next++
    const err = (code: number) => fail?.({ code, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError)
    if (this.denied) {
      setTimeout(() => err(1), 0)
      return id
    }
    if (!this.asks.size) {
      this.streams++
      this.silent = false
    }
    const timer = setTimeout(() => {
      if (once) this.drop(id)
      err(3)
    }, o?.timeout)
    this.asks.set(id, { ok, fail, once, timer })
    return id
  }
  private drop(id: number) {
    clearTimeout(this.asks.get(id)?.timer)
    this.asks.delete(id)
  }
  /** Permission taken away: every watch ends for good. */
  deny() {
    this.denied = true
    for (const [id, a] of [...this.asks]) {
      this.drop(id)
      a.fail?.({ code: 1, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError)
    }
  }
  get open() { return this.asks.size }
  watchPosition = (ok: PositionCallback, fail?: PositionErrorCallback | null, o?: PositionOptions) => {
    this.watches++
    return this.ask(ok, fail, o, false)
  }
  getCurrentPosition = (ok: PositionCallback, fail?: PositionErrorCallback | null, o?: PositionOptions) => void this.ask(ok, fail, o, true)
  clearWatch = (id: number) => this.drop(id)
  end() { clearInterval(this.beat) }
}

const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
let phone: PhoneGps
let gps: WebLocationProvider
let fixes: Fix[]
let errors: FixError[]

const screen = (state: 'visible' | 'hidden') => {
  doc.visibilityState = state
  doc.dispatchEvent(new Event('visibilitychange'))
}
const wait = (s: number) => vi.advanceTimersByTime(s * 1000)
/** Seconds until the next fix, or undefined if none comes in time. */
const untilFix = (max: number) => {
  const n = fixes.length
  for (let s = 1; s <= max; s++) {
    wait(1)
    if (fixes.length > n) return s
  }
  return undefined
}

beforeEach(() => {
  vi.useFakeTimers()
  doc.visibilityState = 'visible'
  phone = new PhoneGps()
  vi.stubGlobal('document', doc)
  vi.stubGlobal('navigator', { geolocation: phone })
  fixes = []
  errors = []
  gps = new WebLocationProvider()
  gps.start((fix, err) => {
    if (fix) fixes.push(fix)
    if (err) errors.push(err)
  })
})
afterEach(() => {
  gps.stop()
  phone.end()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('GPS that went quiet behind a locked screen comes back without a relaunch', () => {
  wait(10)
  screen('hidden')
  wait(10 * 60)
  phone.silent = true
  screen('visible')
  expect(untilFix(120)).toBeLessThanOrEqual(12)
})

test('GPS that goes quiet with the screen on comes back too', () => {
  wait(10)
  phone.silent = true
  expect(untilFix(120)).toBeLessThanOrEqual(20)
})

test('a working GPS is never restarted, locked or not', () => {
  wait(120)
  screen('hidden')
  wait(10 * 60)
  screen('visible')
  expect(untilFix(5)).toBeDefined()
  wait(120)
  expect(phone.streams).toBe(1)
})

test('nothing restarts while the screen is off', () => {
  wait(10)
  screen('hidden')
  phone.silent = true
  wait(30 * 60)
  expect(phone.streams).toBe(1)
})

test('with no signal the tries spread out, so a slow fix has time to land', () => {
  wait(10)
  phone.noSignal = true
  wait(10 * 60)
  expect(phone.streams).toBeGreaterThan(3)
  expect(phone.streams).toBeLessThanOrEqual(14)
  phone.noSignal = false
  expect(untilFix(5)).toBeDefined()
})

test('the first fix of the day gets longer before a restart', () => {
  phone.noSignal = true
  wait(28)
  expect(phone.streams).toBe(1)
})

test('location switched off is reported, and following resumes once it is allowed', () => {
  wait(10)
  phone.deny()
  expect(errors.at(-1)?.denied).toBe(true)
  wait(60)
  phone.denied = false
  expect(untilFix(10)).toBeDefined()
  const n = fixes.length
  wait(10)
  // Every second again, not only when the app asks.
  expect(fixes.length - n).toBeGreaterThanOrEqual(9)
})

test('stopping lets go of the phone\'s GPS at once', () => {
  wait(10)
  phone.silent = true
  wait(8)
  gps.stop()
  expect(phone.open).toBe(0)
  wait(120)
  expect(phone.open).toBe(0)
})
