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

export class WebLocationProvider implements LocationProvider {
  private watchId: number | null = null
  private refreshTimer: ReturnType<typeof setInterval> | null = null
  private lastFix = 0
  private listener: FixListener | null = null
  private onVisible = () => {
    if (document.visibilityState === 'visible') this.refresh()
  }

  start(listener: FixListener): void {
    if (!('geolocation' in navigator)) {
      listener(null, { message: 'This device has no GPS access in the browser.', denied: false })
      return
    }
    this.stop()
    this.listener = listener
    this.watchId = navigator.geolocation.watchPosition(
      (p) => this.emit(p),
      (err) => this.fail(err),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )
    // Phones often stop sending updates while you stand still over a shot.
    // Ask again every few seconds so a still player keeps a fresh fix, and
    // a fix that can't be refreshed shows up as old.
    this.refreshTimer = setInterval(() => {
      if (Date.now() - this.lastFix > 4000) this.refresh()
    }, 5000)
    document.addEventListener('visibilitychange', this.onVisible)
  }

  stop(): void {
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId)
    if (this.refreshTimer) clearInterval(this.refreshTimer)
    document.removeEventListener('visibilitychange', this.onVisible)
    this.watchId = null
    this.refreshTimer = null
    this.listener = null
  }

  private refresh() {
    navigator.geolocation.getCurrentPosition(
      (p) => this.emit(p),
      (err) => this.fail(err),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 },
    )
  }

  private emit(p: GeolocationPosition) {
    this.lastFix = Date.now()
    this.listener?.({
      position: [p.coords.longitude, p.coords.latitude],
      accuracy: p.coords.accuracy,
      // The time we received it: some browsers report a cached fix's old time.
      timestamp: this.lastFix,
      simulated: false,
    })
  }

  private fail(err: GeolocationPositionError) {
    this.listener?.(null, { message: describeError(err), denied: err.code === err.PERMISSION_DENIED })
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
