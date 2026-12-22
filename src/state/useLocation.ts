import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LngLat } from '../domain/types'
import { createLocationProvider } from '../platform/location'
import type { Fix } from '../platform/location'

/** A fix older than this, or less accurate, isn't trusted for yardages. */
export const MAX_FIX_AGE_MS = 15_000
export const MAX_ACCURACY_M = 20

export type GpsQuality = 'good' | 'weak' | 'lost' | 'none'

/** Metres you can drift and still be in the same spot: far less than GPS can tell. */
const SAME_SPOT_M = 0.5
/** A new reading that says nothing new, so the screen needn't be drawn again. */
export function sameFix(a: Fix, b: Fix): boolean {
  if (a.simulated !== b.simulated || Math.abs(a.accuracy - b.accuracy) >= 1 || a.accuracy > MAX_ACCURACY_M !== b.accuracy > MAX_ACCURACY_M) return false
  const north = (b.position[1] - a.position[1]) * 111_195
  const east = (b.position[0] - a.position[0]) * 111_195 * Math.cos((a.position[1] * Math.PI) / 180)
  return Math.hypot(north, east) < SAME_SPOT_M
}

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
  // Only whether the last fix is too old: ticking a clock here redrew every screen every 2 seconds.
  const [old, setOld] = useState(false)
  const lastAt = useRef(0)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!active) return
    provider.start((fix, err) => {
      if (fix) {
        lastAt.current = fix.timestamp
        setGps((g) => (g && sameFix(g, fix) ? g : fix))
        setOld(false)
        setError(undefined)
        setDenied(false)
      } else {
        setError(err?.message)
        setDenied(err?.denied ?? false)
      }
    })
    const tick = setInterval(() => setOld(Date.now() - lastAt.current > MAX_FIX_AGE_MS), 2000)
    return () => {
      provider.stop()
      clearInterval(tick)
    }
  }, [active, provider, attempt])

  // Turned back on after a rest: the last fix is as old as it is.
  const [wasActive, setWasActive] = useState(active)
  if (wasActive !== active) {
    setWasActive(active)
    if (active) setOld(true)
  }

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  const fix: Fix | null = practice
    ? { position: practice, accuracy: 0, timestamp: 0, simulated: true }
    : gps

  let quality: GpsQuality = 'none'
  if (fix) {
    if (fix.simulated) quality = 'good'
    else if (old) quality = 'lost'
    else if (fix.accuracy > MAX_ACCURACY_M) quality = 'weak'
    else quality = 'good'
  }

  return { fix, quality, error, denied, retry, practice, setPractice }
}
