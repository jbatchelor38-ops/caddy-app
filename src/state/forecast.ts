import { useCallback, useEffect, useState } from 'react'
import type { Forecast } from '../domain/teeTimes'
import type { Course } from '../domain/types'
import { fetchForecast } from '../platform/weather'
import type { AppData } from './data'

/** A forecast is reused for this long before it's asked for again. */
const FRESH_MS = 30 * 60_000

// Kept while the app is open, so going back and forth doesn't ask again.
const cache = new Map<string, { at: number; forecast: Forecast }>()

/** Courses the planner can show: any whose place on the map is known. */
export function plannerCourses(d: AppData): Course[] {
  return d.courses.filter((c) => !c.unplaced)
}

/** The course you play most in the app or in your past rounds, else the first one. */
export function homeCourse(d: AppData): Course | undefined {
  const courses = plannerCourses(d)
  const counts = new Map<string, number>()
  for (const r of d.rounds) counts.set(r.courseId, (counts.get(r.courseId) ?? 0) + 1)
  for (const h of d.history) {
    const c = courses.find((x) => x.name === h.courseName)
    if (c) counts.set(c.id, (counts.get(c.id) ?? 0) + 1)
  }
  return courses.slice().sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))[0]
}

export type ForecastStatus = 'loading' | 'ok' | 'error' | 'none'

/** The week's forecast for a course, from Open-Meteo, with the course's rough centre only. */
export function useForecast(course: Course | undefined) {
  const key = course ? `${course.center[0].toFixed(2)},${course.center[1].toFixed(2)}` : ''
  const hit = key ? cache.get(key) : undefined
  const [state, setState] = useState<{ key: string; forecast?: Forecast; status: ForecastStatus }>(() => ({
    key,
    forecast: hit?.forecast,
    status: !course ? 'none' : hit ? 'ok' : 'loading',
  }))
  const [tries, setTries] = useState(0)
  const retry = useCallback(() => setTries((t) => t + 1), [])

  useEffect(() => {
    if (!course) return
    const c = cache.get(key)
    if (c && Date.now() - c.at < FRESH_MS && tries === 0) {
      setState({ key, forecast: c.forecast, status: 'ok' })
      return
    }
    const ctl = new AbortController()
    setState((s) => ({ key, forecast: s.key === key ? s.forecast : undefined, status: 'loading' }))
    fetchForecast(course.center, ctl.signal)
      .then((forecast) => {
        if (ctl.signal.aborted) return
        if (!forecast) throw new Error('No forecast')
        cache.set(key, { at: Date.now(), forecast })
        setState({ key, forecast, status: 'ok' })
      })
      .catch(() => {
        if (!ctl.signal.aborted) setState((s) => ({ key, forecast: s.key === key ? s.forecast : undefined, status: 'error' }))
      })
    return () => ctl.abort()
  }, [key, tries])

  const current = state.key === key ? state : { key, status: 'loading' as const, forecast: undefined }
  return { forecast: current.forecast, status: course ? current.status : 'none', retry }
}
