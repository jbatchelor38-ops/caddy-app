import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LngLat } from '../domain/types'
import { createLocationProvider } from '../platform/location'
import type { Fix } from '../platform/location'

/** A fix older than this, or less accurate, isn't trusted for yardages. */
export const MAX_FIX_AGE_MS = 15_000
export const MAX_ACCURACY_M = 20

export type GpsQuality = 'good' | 'weak' | 'lost' | 'none'

/**
 * Live GPS position, with an optional "practice" position the user can drop
 * on the map to try the app from the couch.
 */
export function useLocation(active: boolean) {
  const provider = useMemo(() => createLocationProvider(), [])
  const [gps, setGps] = useState<Fix | null>(null)
  const [error, setError] = useState<string | undefined>()
  const [denied, setDenied] = useState(false)
  const [practice, setPractice] = useState<LngLat | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!active) return
    provider.start((fix, err) => {
      if (fix) {
        setGps(fix)
        setError(undefined)
        setDenied(false)
      } else {
        setError(err?.message)
        setDenied(err?.denied ?? false)
      }
    })
    const tick = setInterval(() => setNow(Date.now()), 2000)
    return () => {
      provider.stop()
      clearInterval(tick)
    }
  }, [active, provider, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  const fix: Fix | null = practice
    ? { position: practice, accuracy: 0, timestamp: now, simulated: true }
    : gps

  let quality: GpsQuality = 'none'
  if (fix) {
    if (fix.simulated) quality = 'good'
    else if (now - fix.timestamp > MAX_FIX_AGE_MS) quality = 'lost'
    else if (fix.accuracy > MAX_ACCURACY_M) quality = 'weak'
    else quality = 'good'
  }

  return { fix, quality, error, denied, retry, practice, setPractice }
}
