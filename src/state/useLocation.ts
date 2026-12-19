import { useEffect, useMemo, useState } from 'react'
import type { LngLat } from '../domain/types'
import { createLocationProvider } from '../platform/location'
import type { Fix } from '../platform/location'

/**
 * Live GPS position, with an optional "practice" position the user can drop
 * on the map to try the app from the couch.
 */
export function useLocation(active: boolean) {
  const provider = useMemo(() => createLocationProvider(), [])
  const [gps, setGps] = useState<Fix | null>(null)
  const [error, setError] = useState<string | undefined>()
  const [practice, setPractice] = useState<LngLat | null>(null)

  useEffect(() => {
    if (!active) return
    provider.start((fix, err) => {
      if (fix) {
        setGps(fix)
        setError(undefined)
      } else setError(err)
    })
    return () => provider.stop()
  }, [active, provider])

  const fix: Fix | null = practice
    ? { position: practice, accuracy: 0, timestamp: Date.now(), simulated: true }
    : gps

  return { fix, gps, error, practice, setPractice }
}
