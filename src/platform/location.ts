import type { LngLat } from '../domain/types'

export interface Fix {
  position: LngLat
  /** Horizontal accuracy in metres (0 when simulated). */
  accuracy: number
  timestamp: number
  simulated: boolean
}

export interface FixError {
  message: string
  /** The user (or a setting) has blocked location for this site. */
  denied: boolean
}

export type FixListener = (fix: Fix | null, error?: FixError) => void

/**
 * Location adapter. The web build uses the browser Geolocation API; a
 * Capacitor build can swap in @capacitor/geolocation behind the same shape.
 */
export interface LocationProvider {
  start(listener: FixListener): void
  stop(): void
}

/** How often a quiet GPS is checked on. */
const CHECK_MS = 5000
/** Quiet this long with the app on screen, and the GPS is reconnected. */
const RECONNECT_MS = 10_000
/** Just back on screen you're waiting for a number, and a live GPS answers in a second or two. */
const BACK_ON_MS = 5000
/** The first fix of the day is slow: it gets longer. */
const FIRST_FIX_MS = 30_000
/** Each try that finds nothing waits twice as long for the next, up to this. */
const RECONNECT_MAX_MS = 60_000

/**
 * On iPhone every location request in the app shares one stream from the
 * phone. It opens with the first request and closes only when none are left.
 * If it goes quiet (after a long lock, say), asking again just joins the
 * quiet stream, so the only way back is to drop every request and start over.
 * That's why the extra asks here are watches too: a one-time request can't
 * be dropped.
 */
export class WebLocationProvider implements LocationProvider {
  private watchId: number | null = null
  private askId: number | null = null
  private checkTimer: ReturnType<typeof setInterval> | null = null
  private lastFix = 0
  /** When GPS last had a fresh chance to answer: a fix, a (re)start, or the app coming back on screen. */
  private quietSince = 0
  private patience = FIRST_FIX_MS
  private denied = false
  private listener: FixListener | null = null
  private onVisible = () => {
    if (document.visibilityState !== 'visible') return
    this.quietSince = Date.now()
    this.patience = BACK_ON_MS
    this.askNow()
  }

  start(listener: FixListener): void {
    if (!('geolocation' in navigator)) {
      listener(null, { message: 'This device has no GPS access in the browser.', denied: false })
      return
    }
    this.stop()
    this.listener = listener
    this.patience = FIRST_FIX_MS
    this.connect()
    this.checkTimer = setInterval(() => this.check(), CHECK_MS)
    document.addEventListener('visibilitychange', this.onVisible)
  }

  stop(): void {
    this.disconnect()
    if (this.checkTimer) clearInterval(this.checkTimer)
    document.removeEventListener('visibilitychange', this.onVisible)
    this.checkTimer = null
    this.listener = null
  }

  private connect() {
    this.denied = false
    this.quietSince = Date.now()
    this.watchId = navigator.geolocation.watchPosition(
      (p) => this.emit(p),
      (err) => this.fail(err),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )
  }

  private disconnect() {
    this.dropAsk()
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId)
    this.watchId = null
  }

  private check() {
    if (document.visibilityState === 'hidden') return
    // Location switched off isn't a lost signal: only keep asking whether it's back on.
    if (!this.denied && Date.now() - this.quietSince >= this.patience) {
      this.patience = Math.min(this.patience * 2, RECONNECT_MAX_MS)
      this.disconnect()
      this.connect()
      return
    }
    // Phones often stop sending updates while you stand still over a shot.
    // Ask again every few seconds so a still player keeps a fresh fix, and
    // a fix that can't be refreshed shows up as old.
    if (this.askId === null && Date.now() - this.lastFix > 4000) this.askNow()
  }

  /** Asks for one position now, besides the watch. */
  private askNow() {
    this.dropAsk()
    const id = navigator.geolocation.watchPosition(
      (p) => {
        if (this.askId !== id) return
        this.dropAsk()
        this.emit(p)
      },
      (err) => {
        if (this.askId !== id) return
        this.dropAsk()
        this.fail(err)
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 },
    )
    this.askId = id
  }

  private dropAsk() {
    if (this.askId !== null) navigator.geolocation.clearWatch(this.askId)
    this.askId = null
  }

  private emit(p: GeolocationPosition) {
    this.lastFix = Date.now()
    this.quietSince = this.lastFix
    this.patience = RECONNECT_MS
    // Location was off and is back: the old watch ended with it.
    if (this.denied) {
      this.disconnect()
      this.connect()
    }
    this.listener?.({
      position: [p.coords.longitude, p.coords.latitude],
      accuracy: p.coords.accuracy,
      // The time we received it: some browsers report a cached fix's old time.
      timestamp: this.lastFix,
      simulated: false,
    })
  }

  private fail(err: GeolocationPositionError) {
    this.denied = err.code === err.PERMISSION_DENIED
    this.listener?.(null, { message: describeError(err), denied: this.denied })
  }
}

function describeError(err: GeolocationPositionError): string {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return 'Location is off for this app.'
    case err.POSITION_UNAVAILABLE:
      return 'GPS signal not available yet.'
    case err.TIMEOUT:
      return 'Still waiting for a GPS fix…'
    default:
      return err.message
  }
}

export function createLocationProvider(): LocationProvider {
  return new WebLocationProvider()
}

/** One reading of where you are, for setting a course's spot while standing on it. */
export function currentPosition(): Promise<LngLat> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This device has no GPS access in the browser.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve([p.coords.longitude, p.coords.latitude]),
      (err) => reject(new Error(describeError(err))),
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 },
    )
  })
}

/** How long a search waits to learn where you are, permission question included. */
const ROUGH_WAIT_MS = 8000

/**
 * About where you are, to put nearer search results first. A position up to
 * ten minutes old will do. Nothing when location is off or slow: a search
 * never fails or hangs for it.
 */
export function roughPosition(): Promise<LngLat | undefined> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(undefined)
    setTimeout(() => resolve(undefined), ROUGH_WAIT_MS)
    navigator.geolocation.getCurrentPosition(
      (p) => resolve([p.coords.longitude, p.coords.latitude]),
      () => resolve(undefined),
      { enableHighAccuracy: false, maximumAge: 600_000, timeout: 5000 },
    )
  })
}
