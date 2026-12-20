/**
 * The tee time planner: which hours this week are best for a round, from
 * the hourly forecast. All rules here, no network, so it can be tested.
 *
 * Each hour gets a 0–100 "golf score": 100 is calm, dry and comfortable.
 * Wind is the big one on the coast, then rain, then cold or heat. A round
 * is judged over all the hours it covers, leaning on the worst one, since
 * one stormy hour spoils the round.
 */

export interface ForecastHour {
  /** Start of the hour (ms). */
  at: number
  tempF?: number
  windMph: number
  gustMph?: number
  /** Chance of rain, 0–100. */
  rainChance: number
  /** Rain expected in the hour, inches. */
  rainIn: number
  /** WMO weather code: 95–99 is a thunderstorm. */
  code?: number
}

export interface Forecast {
  hours: ForecastHour[]
  /** Sunrise and sunset for each day (ms). */
  days: { sunrise: number; sunset: number }[]
  /** The course's offset from UTC, seconds, for showing its local time. */
  utcOffset: number
}

export type Rating = 'great' | 'good' | 'fair' | 'poor'

export interface HourScore {
  hour: ForecastHour
  score: number
  /** The main thing holding the hour back, if anything. */
  worst?: string
}

export interface TeeWindow {
  start: number
  end: number
  score: number
  rating: Rating
  /** Range over the round. */
  tempLow?: number
  tempHigh?: number
  windMax: number
  gustMax?: number
  rainChanceMax: number
  rainIn: number
  thunder: boolean
  /** One line: why it's good, or what spoils it. */
  why: string
}

export interface DayPlan {
  /** Midnight at the course (ms), as a key. */
  day: number
  sunrise: number
  sunset: number
  /** Daylight hours, for the day's strip. */
  hours: HourScore[]
  best?: TeeWindow
}

const HOUR = 3600_000
/** Rough time for a round, walking or riding at a usual pace. */
export const ROUND_HOURS = { 9: 2.25, 18: 4.5 } as const
/** The first tee time is this long after sunrise, so the dew and frost can lift. */
const AFTER_SUNRISE = 30 * 60_000

const THUNDER = (code?: number) => code !== undefined && code >= 95 && code <= 99

/** How good one hour is for golf, 0–100, and what hurts it most. */
export function scoreHour(h: ForecastHour): HourScore {
  if (THUNDER(h.code)) return { hour: h, score: 0, worst: 'Thunderstorms' }
  const hits: [number, string][] = []
  // Up to 8 mph barely matters; past that each mph costs more.
  const wind = Math.max(0, h.windMph - 8) * 2.5 + Math.max(0, h.windMph - 18) * 1.5
  if (wind) hits.push([wind, h.windMph >= 15 ? 'Windy' : 'Breezy'])
  const gust = h.gustMph !== undefined ? Math.max(0, h.gustMph - 22) * 1.2 : 0
  if (gust) hits.push([gust, 'Gusty'])
  // Chance alone counts for less than rain that's actually expected.
  const rain = h.rainChance * 0.45 + Math.min(h.rainIn, 0.3) * 150
  if (rain >= 5) hits.push([rain, h.rainChance >= 50 || h.rainIn >= 0.04 ? 'Rain likely' : 'Chance of rain'])
  if (h.tempF !== undefined) {
    if (h.tempF < 60) hits.push([(60 - h.tempF) * 1.6, h.tempF < 45 ? 'Cold' : 'Cool'])
    else if (h.tempF > 85) hits.push([(h.tempF - 85) * 2, 'Hot'])
  }
  const penalty = hits.reduce((a, [p]) => a + p, 0)
  const top = hits.sort((a, b) => b[0] - a[0])[0]
  return { hour: h, score: clamp(Math.round(100 - penalty)), worst: top && top[0] >= 8 ? top[1] : undefined }
}

export function rate(score: number): Rating {
  if (score >= 80) return 'great'
  if (score >= 62) return 'good'
  if (score >= 42) return 'fair'
  return 'poor'
}

export const RATING_LABEL: Record<Rating, string> = { great: 'Great', good: 'Good', fair: 'Fair', poor: 'Poor' }

/**
 * A round starting at `start`, judged on the hours it covers. The worst hour
 * counts for 40%, so a dry morning with a storm at the turn isn't "good".
 */
export function scoreWindow(hours: ForecastHour[], start: number, holes: 9 | 18): TeeWindow | undefined {
  const end = start + ROUND_HOURS[holes] * HOUR
  const inside = hours.filter((h) => h.at + HOUR > start && h.at < end)
  // Need the forecast for the whole round.
  if (inside.length < Math.ceil(ROUND_HOURS[holes]) || inside[inside.length - 1].at + HOUR < end) return undefined
  const scored = inside.map(scoreHour)
  const mean = scored.reduce((a, s) => a + s.score, 0) / scored.length
  const min = Math.min(...scored.map((s) => s.score))
  const score = Math.round(mean * 0.6 + min * 0.4)
  const temps = inside.map((h) => h.tempF).filter((t): t is number => t !== undefined)
  const gusts = inside.map((h) => h.gustMph).filter((g): g is number => g !== undefined)
  const w: TeeWindow = {
    start,
    end,
    score,
    rating: rate(score),
    tempLow: temps.length ? Math.round(Math.min(...temps)) : undefined,
    tempHigh: temps.length ? Math.round(Math.max(...temps)) : undefined,
    windMax: Math.round(Math.max(...inside.map((h) => h.windMph))),
    gustMax: gusts.length ? Math.round(Math.max(...gusts)) : undefined,
    rainChanceMax: Math.round(Math.max(...inside.map((h) => h.rainChance))),
    rainIn: Math.round(inside.reduce((a, h) => a + h.rainIn, 0) * 100) / 100,
    thunder: inside.some((h) => THUNDER(h.code)),
    why: '',
  }
  w.why = explain(w, scored)
  return w
}

function explain(w: TeeWindow, scored: HourScore[]): string {
  if (w.thunder) return 'Thunderstorms in the forecast'
  const worst = scored.slice().sort((a, b) => a.score - b.score)[0]
  const parts: string[] = []
  const reason = w.score < 80 && worst.score < 80 ? worst.worst : undefined
  if (reason === 'Windy' || reason === 'Breezy' || reason === 'Gusty') {
    parts.push(`${reason}: up to ${w.windMax} mph${w.gustMax && w.gustMax >= w.windMax + 5 ? `, gusts ${w.gustMax}` : ''}`)
  } else if (reason === 'Rain likely' || reason === 'Chance of rain') {
    parts.push(`${reason} (${w.rainChanceMax}%)`)
  } else if (reason === 'Cold' || reason === 'Cool' || reason === 'Hot') {
    parts.push(reason)
  }
  if (!parts.length) {
    parts.push(w.windMax <= 8 ? `Light wind, ${w.windMax} mph` : `Wind ${w.windMax} mph`)
    parts.push(w.rainChanceMax < 15 ? 'dry' : `${w.rainChanceMax}% rain`)
  }
  if (w.tempLow !== undefined && w.tempHigh !== undefined) {
    parts.push(w.tempLow === w.tempHigh ? `${w.tempLow}°` : `${w.tempLow}–${w.tempHigh}°`)
  }
  return parts.join(', ')
}

/** Midnight at the course for a moment, as ms (the course's own calendar day). */
export function courseDay(at: number, utcOffset: number): number {
  const local = at + utcOffset * 1000
  return local - (((local % 86_400_000) + 86_400_000) % 86_400_000) - utcOffset * 1000
}

/**
 * The best round each day: tee times on the hour and half hour from just
 * after sunrise until there's no longer daylight to finish. Times already
 * gone are skipped.
 */
export function planWeek(f: Forecast, holes: 9 | 18, now = Date.now()): DayPlan[] {
  const out: DayPlan[] = []
  const step = 30 * 60_000
  for (const d of f.days) {
    if (!(d.sunset > d.sunrise)) continue
    const day = courseDay(d.sunrise, f.utcOffset)
    const hours = f.hours.filter((h) => h.at + HOUR > d.sunrise && h.at < d.sunset).map(scoreHour)
    let best: TeeWindow | undefined
    const first = Math.ceil((d.sunrise + AFTER_SUNRISE) / step) * step
    const last = d.sunset - ROUND_HOURS[holes] * HOUR
    for (let t = Math.max(first, Math.ceil(now / step) * step); t <= last; t += step) {
      const w = scoreWindow(f.hours, t, holes)
      // Ties go to the earlier time: more daylight in hand.
      if (w && (!best || w.score > best.score)) best = w
    }
    if (hours.length || best) out.push({ day, sunrise: d.sunrise, sunset: d.sunset, hours, best })
  }
  return out
}

/** The top picks across the week, at most one a day, best first. */
export function bestTimes(days: DayPlan[], count = 3): TeeWindow[] {
  return days
    .map((d) => d.best)
    .filter((w): w is TeeWindow => Boolean(w))
    .sort((a, b) => b.score - a.score || a.start - b.start)
    .slice(0, count)
}

// ------------------------------------------------------------- formatting

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** "8:30 AM" in the course's own time. */
export function clockAt(at: number, utcOffset: number): string {
  const d = new Date(at + utcOffset * 1000)
  const h = d.getUTCHours()
  const m = d.getUTCMinutes()
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
}

/** "Today", "Tomorrow", or "Tuesday" (within the week). */
export function dayName(at: number, utcOffset: number, now = Date.now(), short = false): string {
  const diff = Math.round((courseDay(at, utcOffset) - courseDay(now, utcOffset)) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  const wd = new Date(at + utcOffset * 1000).getUTCDay()
  return (short ? DAYS : LONG_DAYS)[wd]
}

function clamp(n: number) {
  return Math.max(0, Math.min(100, n))
}
