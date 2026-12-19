import type { LngLat } from '../domain/types'

export interface Fix {
  position: LngLat
  /** Horizontal accuracy in metres (0 when simulated). */
  accuracy: number
  timestamp: number
  simulated: boolean
}

export type FixListener = (fix: Fix | null, error?: string) => void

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

  start(listener: FixListener): void {
    if (!('geolocation' in navigator)) {
      listener(null, 'This device has no GPS access in the browser.')
      return
    }
    this.stop()
    this.watchId = navigator.geolocation.watchPosition(
      (p) =>
        listener({
          position: [p.coords.longitude, p.coords.latitude],
          accuracy: p.coords.accuracy,
          timestamp: p.timestamp,
          simulated: false,
        }),
      (err) => listener(null, describeError(err)),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    )
  }

  stop(): void {
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId)
    this.watchId = null
  }
}

function describeError(err: GeolocationPositionError): string {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return 'Location permission is off. Allow location for this site in your phone settings.'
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
