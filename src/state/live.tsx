import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Weather } from '../domain/playsLike'
import type { BallLie, LngLat, Stance } from '../domain/types'
import { fetchWeather } from '../platform/weather'
import type { TargetSet } from './game'
import { useLocation } from './useLocation'

type Location = ReturnType<typeof useLocation>

/** Weather older than this isn't used for plays-like. */
export const WEATHER_MAX_AGE_MS = 45 * 60 * 1000
const WEATHER_REFRESH_MS = 10 * 60 * 1000
const SAVER_REFRESH_MS = 30 * 60 * 1000

export type WeatherStatus = 'off' | 'loading' | 'ok' | 'error'

interface Live {
  loc: Location
  /** The spot tapped on the map, shared by the Hole and Caddy tabs. */
  target?: LngLat
  setTarget: (p: LngLat | undefined) => void
  /** When and where you tapped it, so it can go once that shot is hit. */
  targetSet?: TargetSet
  /** The club you picked over the caddy's, shared by the Hole and Caddy tabs. */
  pick?: ClubPick
  setPick: (p: ClubPick | undefined) => void
  /** The lie you picked for the ball you're standing at. */
  ball?: BallPick
  setBall: (b: BallPick | undefined) => void
  weather?: Weather
  weatherStatus: WeatherStatus
  refreshWeather: () => void
}

/**
 * A club you chose instead of the caddy's pick. It only counts for the spot
 * it was chosen at: `key` names the round, the hole and the caddy's own
 * club, so walking to a new spot or the next hole drops it.
 */
export interface ClubPick {
  clubId: string
  key: string
}

/** A lie you picked before hitting. Only good for this ball: see ballSpot. */
export interface BallPick {
  lie?: BallLie
  stance?: Stance
  /** The round and hole it was picked on. */
  key: string
  setAt: number
  at?: LngLat
}

const LiveContext = createContext<Live | null>(null)

/** GPS, weather and the tapped target, kept while you switch tabs during a round. */
export function LiveProvider({ active, resting = false, saver = false, center, children }: {
  active: boolean
  /** Battery saver, away from the map: GPS is off until you come back to it. */
  resting?: boolean
  saver?: boolean
  center?: LngLat
  children: ReactNode
}) {
  // center is only passed while wind or temperature is switched on.
  const loc = useLocation(active && !resting)
  const [aim, setAim] = useState<{ p: LngLat; set: TargetSet } | undefined>()
  const setTarget = (p: LngLat | undefined) => setAim(p && { p, set: { at: Date.now(), from: loc.fix?.position } })
  const [pick, setPick] = useState<ClubPick | undefined>()
  const [ball, setBall] = useState<BallPick | undefined>()
  const { weather, status, refresh } = useWeather(active ? center : undefined, saver ? SAVER_REFRESH_MS : WEATHER_REFRESH_MS)
  return (
    <LiveContext.Provider value={{ loc, target: aim?.p, targetSet: aim?.set, setTarget, pick, setPick, ball, setBall, weather, weatherStatus: status, refreshWeather: refresh }}>
      {children}
    </LiveContext.Provider>
  )
}

const READING_KEY = 'caddy-weather'

function loadReading(): { w: Weather; key: string } | undefined {
  try {
    const r = JSON.parse(localStorage.getItem(READING_KEY) ?? 'null') as { w?: Weather; key?: unknown } | null
    const w = r?.w
    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
    if (r && typeof r.key === 'string' && w && fin(w.at) && w.at <= Date.now() + 60 * 60 * 1000 && fin(w.windMph) && w.windMph >= 0 && w.windMph <= 120 && fin(w.windFromDeg)) {
      return {
        key: r.key,
        w: {
          at: w.at,
          windMph: w.windMph,
          windFromDeg: ((w.windFromDeg % 360) + 360) % 360,
          gustMph: fin(w.gustMph) && w.gustMph >= 0 && w.gustMph <= 150 ? w.gustMph : undefined,
          tempF: fin(w.tempF) && w.tempF > -40 && w.tempF < 130 ? w.tempF : undefined,
        },
      }
    }
  } catch {
    // Unreadable or blocked: start without one.
  }
  return undefined
}

function saveReading(r: { w: Weather; key: string }) {
  try {
    localStorage.setItem(READING_KEY, JSON.stringify(r))
  } catch {
    // Storage full or blocked: the reading still works until the app closes.
  }
}

/**
 * Fetches the weather for a spot every 10 minutes while the app is open.
 * A reading is only handed out while it's fresh, and only for the spot it
 * was fetched for, so yesterday's wind at another course is never used.
 */
function useWeather(at: LngLat | undefined, every: number) {
  // The last reading is kept on the phone, so reopening the app with no signal still has it.
  const [reading, setReading] = useState<{ w: Weather; key: string } | undefined>(loadReading)
  const [status, setStatus] = useState<WeatherStatus>('off')
  const [attempt, setAttempt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const lastFetch = useRef(0)
  const busy = useRef(false)
  const lat = at?.[1]
  const lng = at?.[0]
  const key = lat === undefined || lng === undefined ? undefined : `${lat.toFixed(2)},${lng.toFixed(2)}`

  useEffect(() => {
    if (lat === undefined || lng === undefined || !key) return
    const ctl = new AbortController()
    const load = () => {
      if (document.visibilityState === 'hidden' || busy.current) return
      // No signal: say so now, and load the moment it's back, rather than waiting out a request that can't work.
      if (navigator.onLine === false) return setStatus('error')
      busy.current = true
      lastFetch.current = Date.now()
      setStatus('loading')
      fetchWeather([lng, lat], ctl.signal)
        .then((w) => {
          if (!w) throw new Error('no reading')
          setReading({ w, key })
          saveReading({ w, key })
          setStatus('ok')
        })
        .catch(() => {
          if (!ctl.signal.aborted) setStatus('error')
        })
        .finally(() => {
          busy.current = false
          setNow(Date.now())
        })
    }
    load()
    const timer = setInterval(load, every)
    // Keeps "fresh" honest while the screen stays on.
    const tick = setInterval(() => setNow(Date.now()), 60_000)
    // Coming back to the app after a while: get a fresh reading.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      setNow(Date.now())
      if (Date.now() - lastFetch.current > every) load()
    }
    window.addEventListener('online', load)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      ctl.abort()
      busy.current = false
      clearInterval(timer)
      clearInterval(tick)
      window.removeEventListener('online', load)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [lat, lng, key, attempt, every])

  const refresh = useCallback(() => setAttempt((n) => n + 1), [])
  if (!key) return { weather: undefined, status: 'off' as const, refresh }
  const fresh = reading && reading.key === key && now - reading.w.at < WEATHER_MAX_AGE_MS ? reading.w : undefined
  return { weather: fresh, status, refresh }
}

export function useLive(): Live {
  const l = useContext(LiveContext)
  if (!l) throw new Error('useLive outside LiveProvider')
  return l
}
