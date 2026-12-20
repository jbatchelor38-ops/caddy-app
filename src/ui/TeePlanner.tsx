import { useEffect, useMemo, useState } from 'react'
import { bestTimes, clockAt, dayName, planWeek, rate, RATING_LABEL } from '../domain/teeTimes'
import type { DayPlan, TeeWindow } from '../domain/teeTimes'
import { useOnline } from '../platform/network'
import { homeCourse, plannerCourses, useForecast } from '../state/forecast'
import { useStore } from '../state/store'
import { ChevronLeft, ChevronRight } from './icons'

// Your picks, kept while the app is open.
let pickedCourse: string | undefined
let pickedHoles: 9 | 18 = 18

function usePlannerCourse() {
  const { data } = useStore()
  const courses = useMemo(() => plannerCourses(data), [data])
  const fallback = useMemo(() => homeCourse(data), [data])
  const [id, setId] = useState(pickedCourse)
  const course = courses.find((c) => c.id === id) ?? fallback
  return { course, courses, setCourse: (v: string) => setId((pickedCourse = v)) }
}

/** The time now, refreshed once a minute, so tee times that have gone drop off. */
function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}

function Pill({ w }: { w: Pick<TeeWindow, 'rating'> }) {
  return <span className={`tt-pill ${w.rating}`}>{RATING_LABEL[w.rating]}</span>
}

/** The Caddy tab's card: the best time to play this week, with a way into the full planner. */
export function PlannerCard({ onOpen }: { onOpen: () => void }) {
  const { course } = usePlannerCourse()
  const { forecast, status } = useForecast(course)
  const now = useNow()
  const top = useMemo(() => (forecast ? bestTimes(planWeek(forecast, pickedHoles, now), 1)[0] : undefined), [forecast, now])
  if (!course) return null
  return (
    <button className="card tt-card" onClick={onOpen} aria-label={`Best time to play at ${course.name}. Open the tee time planner.`}>
      <span className="card-head">
        <span className="card-title">Best time to play</span>
        <ChevronRight size={16} />
      </span>
      {top && forecast ? (
        <span className="tt-top">
          <span className="tt-when">
            <b>{dayName(top.start, forecast.utcOffset, now)}, {clockAt(top.start, forecast.utcOffset)}</b>
            <Pill w={top} />
          </span>
          <span className="secondary">{top.why}</span>
        </span>
      ) : (
        <span className="secondary">
          {status === 'loading' ? 'Checking the forecast\u2026' : status === 'error' ? 'The forecast didn\u2019t load. Tap to try again.' : 'No daylight left for a round in this forecast.'}
        </span>
      )}
      <span className="footnote tt-foot">{pickedHoles} holes at {course.name}, from this week&rsquo;s wind and rain</span>
    </button>
  )
}

/** The week, day by day: the best tee time each day and how every daylight hour looks. */
export function TeePlannerScreen({ onBack }: { onBack: () => void }) {
  const { course, courses, setCourse } = usePlannerCourse()
  const { forecast, status, retry } = useForecast(course)
  const online = useOnline()
  const [holes, setHolesState] = useState<9 | 18>(pickedHoles)
  const setHoles = (h: 9 | 18) => setHolesState((pickedHoles = h))
  const now = useNow()
  useEffect(() => {
    document.querySelector('.app main')?.scrollTo(0, 0)
  }, [])
  const days = useMemo(() => (forecast ? planWeek(forecast, holes, now) : []), [forecast, holes, now])
  const top = bestTimes(days, 3)
  const off = forecast?.utcOffset ?? 0

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Caddy</button></div>
        <h1 className="large-title">Tee Times</h1>
        <p className="secondary">The best times to play this week, from the wind, rain and temperature.</p>
      </header>

      {courses.length === 0 ? (
        <p className="footnote">Add a course on the Play tab first, so the planner knows where to look.</p>
      ) : (
        <>
          <div className="group">
            <label className="row-item">
              <span>Course</span>
              <select value={course?.id} onChange={(e) => setCourse(e.target.value)}>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          </div>
          <div className="segmented" role="group" aria-label="Round length">
            {([18, 9] as const).map((h) => (
              <button key={h} aria-pressed={holes === h} onClick={() => setHoles(h)}>{h} holes</button>
            ))}
          </div>

          {status === 'error' && !forecast && (
            <div className="card">
              <p className="secondary">
                {online ? 'The forecast didn\u2019t load.' : 'No signal, so there\u2019s no forecast right now.'}
              </p>
              <button className="btn-tinted" onClick={retry}>Try Again</button>
            </div>
          )}
          {status === 'loading' && !forecast && <p className="footnote">Checking the forecast&hellip;</p>}

          {forecast && (
            <>
              <h2 className="group-label">Best this week</h2>
              {top.length === 0 ? (
                <p className="footnote">No daylight left for {holes} holes in this forecast. Try 9 holes.</p>
              ) : (
                <div className="group">
                  {top.map((w) => (
                    <div key={w.start} className="row-item tt-best">
                      <span className="tt-best-text">
                        <b>{dayName(w.start, off, now)}, {clockAt(w.start, off)}</b>
                        <span className="secondary">{w.why}</span>
                      </span>
                      <Pill w={w} />
                    </div>
                  ))}
                </div>
              )}

              <h2 className="group-label">Day by day</h2>
              <div className="tt-days">
                {days.map((d) => <DayRow key={d.day} d={d} off={off} now={now} holes={holes} />)}
              </div>
              <div className="tt-key" aria-hidden="true">
                {(['great', 'good', 'fair', 'poor'] as const).map((r) => (
                  <span key={r}><i className={`tt-cell ${r}`} /> {RATING_LABEL[r]}</span>
                ))}
              </div>
              <p className="footnote">
                Each bar is an hour of daylight at the course. The gold outline is the best {holes === 18 ? '4\u00bd' : '2\u00bc'} hours
                for a round. Wind counts most, then rain, then cold or heat. Times are the course&rsquo;s own.
                Forecast from Open-Meteo{status === 'loading' ? ', updating' : ''}.
              </p>
            </>
          )}
        </>
      )}
    </div>
  )
}

function DayRow({ d, off, now, holes }: { d: DayPlan; off: number; now: number; holes: 9 | 18 }) {
  const b = d.best
  return (
    <section className="card tt-day" aria-label={dayName(d.sunrise, off, now)}>
      <div className="tt-day-head">
        <b>{dayName(d.sunrise, off, now)}</b>
        {b ? (
          <span className="tt-when">
            <span className="tt-time">{clockAt(b.start, off)}</span>
            <Pill w={b} />
          </span>
        ) : (
          <span className="secondary">No time left for {holes}</span>
        )}
      </div>
      {b && <span className="secondary small">{b.why}</span>}
      <div className="tt-strip" aria-hidden="true">
        {d.hours.map((h) => {
          const inBest = b && h.hour.at + 3_600_000 > b.start && h.hour.at < b.end
          return (
            <span key={h.hour.at} className={`tt-hour${inBest ? ' best' : ''}`}>
              <i className={`tt-cell ${rate(h.score)}`} />
              <small>{hourLabel(h.hour.at, off)}</small>
            </span>
          )
        })}
      </div>
    </section>
  )
}

/** "7a", "12p": only every third hour gets a label, to keep the strip clean. */
function hourLabel(at: number, off: number) {
  const h = new Date(at + off * 1000).getUTCHours()
  if (h % 3) return ''
  return `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`
}
