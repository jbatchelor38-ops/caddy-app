import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Weather } from '../domain/playsLike'
import type { LngLat } from '../domain/types'
import { fetchWeather } from '../platform/weather'
import { useLocation } from './useLocation'

type Location = ReturnType<typeof useLocation>

/** Weather older than this isn't used for plays-like. */
export const WEATHER_MAX_AGE_MS = 45 * 60 * 1000
const WEATHER_REFRESH_MS = 10 * 60 * 1000

export type WeatherStatus = 'off' | 'loading' | 'ok' | 'error'

interface Live {
  loc: Location
  /** The spot tapped on the map, shared by the Hole and Caddy tabs. */
  target?: LngLat
  setTarget: (p: LngLat | undefined) => void
  weather?: Weather
  weatherStatus: WeatherStatus
  refreshWeather: () => void
}

const LiveContext = createContext<Live | null>(null)

/** GPS, weather and the tapped target, kept while you switch tabs during a round. */
export function LiveProvider({ active, center, children }: { active: boolean; center?: LngLat; children: ReactNode }) {
  const loc = useLocation(active)
  const [target, setTarget] = useState<LngLat | undefined>()
  const { weather, status, refresh } = useWeather(active ? center : undefined)
  return (
    <LiveContext.Provider value={{ loc, target, setTarget, weather, weatherStatus: status, refreshWeather: refresh }}>
      {children}
    </LiveContext.Provider>
  )
}

/** Fetches the weather for a spot every 10 minutes while the app is open. */
function useWeather(at: LngLat | undefined) {
  const [weather, setWeather] = useState<Weather>()
  const [status, setStatus] = useState<WeatherStatus>('off')
  const [attempt, setAttempt] = useState(0)
  const lastFetch = useRef(0)
  const lat = at?.[1]
  const lng = at?.[0]

  useEffect(() => {
    if (lat === undefined || lng === undefined) return
    const ctl = new AbortController()
    const load = () => {
      if (document.visibilityState === 'hidden') return
      lastFetch.current = Date.now()
      setStatus((s) => (s === 'ok' ? s : 'loading'))
      fetchWeather([lng, lat], ctl.signal)
        .then((w) => {
          if (!w) throw new Error('no reading')
          setWeather(w)
          setStatus('ok')
        })
        .catch(() => {
          if (ctl.signal.aborted) return
          setStatus('error')
          // Keep the last reading a while, but not forever.
          setWeather((w) => (w && Date.now() - w.at < WEATHER_MAX_AGE_MS ? w : undefined))
        })
    }
    load()
    const timer = setInterval(load, WEATHER_REFRESH_MS)
    // Coming back to the app after a while: get a fresh reading.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetch.current > WEATHER_REFRESH_MS) load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      ctl.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [lat, lng, attempt])

  const refresh = useCallback(() => setAttempt((n) => n + 1), [])
  const off = lat === undefined || lng === undefined
  return { weather: off ? undefined : weather, status: off ? ('off' as const) : status, refresh }
}

export function useLive(): Live {
  const l = useContext(LiveContext)
  if (!l) throw new Error('useLive outside LiveProvider')
  return l
}
