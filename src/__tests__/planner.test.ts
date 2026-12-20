import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { gapReport } from '../domain/gapping'
import type { ClubStats } from '../domain/learning'
import { bestTimes, clockAt, courseDay, dayName, planWeek, rate, scoreHour, scoreWindow } from '../domain/teeTimes'
import type { Forecast, ForecastHour } from '../domain/teeTimes'
import type { Club } from '../domain/types'
import { forecastUrl, parseForecast } from '../platform/weather'

// Made-up weather for a made-up place. Times are UTC; the "course" is 5 hours behind.
const OFFSET = -5 * 3600
const H = 3600_000
const DAY0 = Date.UTC(2027, 3, 5) - OFFSET * 1000 // midnight at the course, Monday 5 April 2027
const calm = (at: number, over: Partial<ForecastHour> = {}): ForecastHour => ({ at, tempF: 70, windMph: 5, gustMph: 10, rainChance: 0, rainIn: 0, code: 1, ...over })

function week(days = 3, tweak: (h: ForecastHour, day: number, hour: number) => Partial<ForecastHour> = () => ({})): Forecast {
  const hours: ForecastHour[] = []
  for (let i = 0; i < days * 24; i++) {
    const at = DAY0 + i * H
    hours.push(calm(at, tweak(calm(at), Math.floor(i / 24), i % 24)))
  }
  return {
    hours,
    days: Array.from({ length: days }, (_, d) => ({ sunrise: DAY0 + d * 86_400_000 + 7 * H, sunset: DAY0 + d * 86_400_000 + 19 * H })),
    utcOffset: OFFSET,
  }
}

describe('scoring the weather', () => {
  it('rates a calm, dry, mild hour great and a stormy one zero', () => {
    expect(scoreHour(calm(0)).score).toBe(100)
    expect(scoreHour(calm(0, { code: 95 })).score).toBe(0)
    expect(rate(scoreHour(calm(0)).score)).toBe('great')
  })
  it('wind costs more the stronger it gets, and says so', () => {
    const s12 = scoreHour(calm(0, { windMph: 12 }))
    const s20 = scoreHour(calm(0, { windMph: 20, gustMph: 30 }))
    expect(s12.score).toBeGreaterThan(s20.score)
    expect(s20.worst).toBe('Windy')
    expect(s20.score).toBeLessThan(62)
  })
  it('rain and cold count', () => {
    expect(scoreHour(calm(0, { rainChance: 80, rainIn: 0.1 })).worst).toBe('Rain likely')
    expect(scoreHour(calm(0, { tempF: 40 })).worst).toBe('Cold')
    expect(scoreHour(calm(0, { tempF: 40 })).score).toBeLessThan(scoreHour(calm(0, { tempF: 55 })).score)
  })
  it('one bad hour drags the round down', () => {
    const f = week(1, (_h, _d, hour) => (hour === 14 ? { rainChance: 90, rainIn: 0.2 } : {}))
    const morning = scoreWindow(f.hours, DAY0 + 8 * H, 18)!
    const afternoon = scoreWindow(f.hours, DAY0 + 12 * H, 18)!
    expect(morning.score).toBe(100)
    expect(afternoon.score).toBeLessThan(70)
    expect(afternoon.why).toMatch(/Rain likely \(90%\)/)
    expect(morning.why).toBe('Light wind, 5 mph, dry, 70°')
  })
  it('needs the forecast for the whole round', () => {
    const f = week(1)
    expect(scoreWindow(f.hours, DAY0 + 22 * H, 18)).toBeUndefined()
  })
})

describe('planning the week', () => {
  it('finds the calm morning before the afternoon wind', () => {
    // Every day gets windy after noon (course time); day 2 is wet all day.
    const f = week(3, (_h, day, hour) => ({
      ...(hour >= 12 ? { windMph: 22, gustMph: 32 } : {}),
      ...(day === 1 ? { rainChance: 70, rainIn: 0.05 } : {}),
    }))
    const now = DAY0 // midnight before day 1
    const days = planWeek(f, 18, now)
    expect(days).toHaveLength(3)
    // Starts no earlier than 30 min after sunrise, and the round ends by noon.
    expect(clockAt(days[0].best!.start, OFFSET)).toBe('7:30 AM')
    expect(days[0].best!.rating).toBe('great')
    expect(days[1].best!.score).toBeLessThan(days[0].best!.score)
    const top = bestTimes(days, 2)
    expect(top.map((w) => dayName(w.start, OFFSET, now))).toEqual(['Today', 'Wednesday'])
  })
  it('skips tee times already gone and rounds that would finish in the dark', () => {
    const f = week(1)
    const days = planWeek(f, 18, DAY0 + 11 * H) // 11 AM at the course
    expect(days[0].best!.start).toBeGreaterThanOrEqual(DAY0 + 11 * H)
    // Sunset 7 PM: no 18 holes left after 2:30 PM, but there's time for 9.
    expect(planWeek(f, 18, DAY0 + 15 * H)[0].best).toBeUndefined()
    expect(planWeek(f, 9, DAY0 + 15 * H)[0].best).toBeDefined()
  })
  it('works out the course day and clock', () => {
    expect(courseDay(DAY0 + 23 * H, OFFSET)).toBe(DAY0)
    expect(clockAt(DAY0 + 8 * H + 30 * 60_000, OFFSET)).toBe('8:30 AM')
    expect(clockAt(DAY0 + 12 * H, OFFSET)).toBe('12 PM')
    expect(clockAt(DAY0, OFFSET)).toBe('12 AM')
  })
})

describe('reading the forecast', () => {
  it('asks for the course area only, in course time', () => {
    const u = new URL(forecastUrl([-77.123456, 34.987654]))
    expect(u.searchParams.get('latitude')).toBe('34.99')
    expect(u.searchParams.get('longitude')).toBe('-77.12')
    expect(u.searchParams.get('timezone')).toBe('auto')
  })
  it('parses Open-Meteo hourly data and drops bad values', () => {
    const t0 = 1_800_000_000
    const time = Array.from({ length: 30 }, (_, i) => t0 + i * 3600)
    const f = parseForecast({
      utc_offset_seconds: -18000,
      hourly: {
        time,
        temperature_2m: time.map(() => 61),
        precipitation_probability: time.map((_, i) => (i === 0 ? null : 20)),
        precipitation: time.map(() => 0),
        weather_code: time.map(() => 3),
        wind_speed_10m: time.map((_, i) => (i === 1 ? -4 : 9)),
        wind_gusts_10m: time.map(() => 15),
      },
      daily: { sunrise: [t0 + 3600], sunset: [t0 + 12 * 3600] },
    })!
    expect(f.hours).toHaveLength(29)
    expect(f.hours[0]).toMatchObject({ at: t0 * 1000, tempF: 61, rainChance: 0, windMph: 9 })
    expect(f.utcOffset).toBe(-18000)
    expect(f.days).toEqual([{ sunrise: (t0 + 3600) * 1000, sunset: (t0 + 12 * 3600) * 1000 }])
    expect(parseForecast({})).toBeUndefined()
    expect(parseForecast(null)).toBeUndefined()
  })
})

const stat = (name: string, middle: number, count = 8): ClubStats => ({
  code: '', name, count, logged: count, average: middle, middle, distanceSpread: 5, low: middle - 5, high: middle + 5, dropped: 0, aimed: 0,
})

describe('club gapping', () => {
  it('a standard bag has no problems except the wide wedges', () => {
    const r = gapReport(defaultBag(), [], false)
    expect(r.clubs[0].club.name).toBe('Driver')
    expect(r.count).toBe(13) // 12 plus a putter
    expect(r.issues.map((i) => i.kind)).toEqual(['wide', 'wide'])
    expect(r.issues[0].title).toBe('Gap: GW to SW')
    expect(r.averageGap).toBe(15)
  })
  it('finds overlaps and big gaps, and names the club that fills one', () => {
    const bag: Club[] = [
      ['Driver', 230], ['3 Wood', 212], ['5 Iron', 172], ['6 Iron', 168], ['7 Iron', 155], ['8 Iron', 145], ['9 Iron', 134], ['PW', 122], ['SW', 88], ['LW', 70],
    ].map(([name, carry], i) => ({ id: `c${i}`, name: name as string, carry: carry as number, enabled: true }))
    const r = gapReport(bag, [], false)
    const kinds = r.gaps.map((g) => `${g.longer.club.name}>${g.shorter.club.name}:${g.kind}`)
    expect(kinds).toContain('3 Wood>5 Iron:big')
    expect(kinds).toContain('5 Iron>6 Iron:overlap')
    expect(kinds).toContain('PW>SW:big')
    const pw = r.issues.find((i) => i.title.includes('PW to SW'))!
    expect(pw.text).toMatch(/gap wedge carrying about 105/)
    expect(r.issues.find((i) => i.title.includes('3 Wood'))!.text).toMatch(/hybrid carrying about 192/)
  })
  it('uses tracked carries, less roll, when asked and there are enough shots', () => {
    const bag = defaultBag()
    const stats = [stat('7 Iron', 151), stat('8 Iron', 150), stat('9 Iron', 140, 3)]
    const r = gapReport(bag, stats, true)
    const seven = r.clubs.find((c) => c.club.name === '7 Iron')!
    expect(seven.carry).toBe(146) // 151 less 5 roll
    expect(seven.tracked).toEqual({ shots: 8, roll: 5 })
    // Too few 9 Iron shots: bag number.
    expect(r.clubs.find((c) => c.club.name === '9 Iron')!.tracked).toBeUndefined()
    expect(r.issues.some((i) => i.kind === 'overlap')).toBe(true)
    expect(gapReport(bag, stats, false).trackedCount).toBe(0)
  })
  it('flags a full bag over 14 and a bag with nothing short', () => {
    const bag = [...defaultBag(), { id: 'p', name: 'Putter', carry: 0, enabled: true }, { id: 'x', name: '4 Iron', carry: 185, enabled: true }, { id: 'y', name: '2 Hybrid', carry: 200, enabled: true }]
    const r = gapReport(bag, [], false)
    expect(r.count).toBe(15)
    expect(r.issues.some((i) => i.kind === 'too-many')).toBe(true)
    const short = gapReport(defaultBag().filter((c) => !['SW', 'LW'].includes(c.name)), [], false)
    expect(short.issues.find((i) => i.kind === 'short-end')!.title).toBe('Nothing shorter than 105 yd')
  })
})
