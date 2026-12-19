import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { aimSide, describeWind, makesNoDifference, playsLike, windComponents } from '../domain/playsLike'
import type { Weather } from '../domain/playsLike'
import type { Course, LngLat, Round } from '../domain/types'
import { ElevationCache, elevationKey, parseElevation } from '../platform/elevation'
import { parseWeather, weatherUrl } from '../platform/weather'
import { offset } from '../geo/geo'
import { defaults } from '../state/data'
import { caddyAdvice, holeView } from '../state/round'

const calm = (over: Partial<Weather> = {}): Weather => ({ windMph: 0, windFromDeg: 0, tempF: 70, at: 0, ...over })

describe('wind components', () => {
  it('splits wind into head and cross parts', () => {
    // Shot due north. Wind from the north is straight into you.
    expect(windComponents(10, 0, 0)).toEqual({ head: 10, cross: 0 })
    // Wind from the south is behind you.
    const tail = windComponents(10, 180, 0)
    expect(tail.head).toBeCloseTo(-10)
    expect(tail.cross).toBeCloseTo(0)
    // Wind from the east is from your right (pushes the ball left).
    const right = windComponents(10, 90, 0)
    expect(right.head).toBeCloseTo(0)
    expect(right.cross).toBeCloseTo(10)
    // Shot due east, wind from the north: from the left.
    expect(windComponents(10, 0, 90).cross).toBeCloseTo(-10)
  })
})

describe('plays like', () => {
  it('adds 1% per mph into the wind and takes 0.5% per mph downwind', () => {
    expect(playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ windMph: 10, windFromDeg: 0 }) }).playsLike).toBe(165)
    expect(playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ windMph: 10, windFromDeg: 180 }) }).playsLike).toBe(142)
  })

  it('counts a yard for every 3 feet of rise or drop, and calls small changes level', () => {
    const up = playsLike({ yards: 150, shotBearingDeg: 0, fromFt: 20, toFt: 32 })
    expect(up.elevation).toBe(4)
    expect(up.riseFt).toBe(12)
    expect(up.playsLike).toBe(154)
    expect(playsLike({ yards: 150, shotBearingDeg: 0, fromFt: 32, toFt: 20 }).playsLike).toBe(146)
    expect(playsLike({ yards: 150, shotBearingDeg: 0, fromFt: 20, toFt: 24 }).elevation).toBe(0)
    // A 400 ft difference on one hole is bad data: ignored.
    expect(playsLike({ yards: 150, shotBearingDeg: 0, fromFt: 0, toFt: 400 }).elevation).toBeUndefined()
  })

  it('plays longer in cold air and shorter in hot air', () => {
    expect(playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ tempF: 50 }) }).temperature).toBe(3)
    expect(playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ tempF: 90 }) }).temperature).toBe(-3)
  })

  it('adds the rounded parts so the explanation sums exactly', () => {
    const p = playsLike({ yards: 151.4, shotBearingDeg: 30, weather: calm({ windMph: 13, windFromDeg: 70, tempF: 48 }), fromFt: 10, toFt: 25 })
    expect(p.playsLike).toBe(Math.round(151.4) + p.wind! + p.elevation! + p.temperature!)
  })

  it('leaves out what is switched off or unknown', () => {
    const p = playsLike({
      yards: 150,
      shotBearingDeg: 0,
      weather: calm({ windMph: 10 }),
      fromFt: 0,
      toFt: 30,
      use: { wind: false, elevation: true, temperature: false },
    })
    expect(p.wind).toBeUndefined()
    expect(p.temperature).toBeUndefined()
    expect(p.playsLike).toBe(160)
    const nothing = playsLike({ yards: 150, shotBearingDeg: 0 })
    expect(nothing.playsLike).toBe(150)
    expect(nothing.elevation).toBeUndefined()
    // A setting left out means on.
    expect(playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ windMph: 10 }), use: { elevation: false } }).wind).toBe(15)
  })

  it('says which way to aim for a crosswind', () => {
    const p = playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ windMph: 10, windFromDeg: 90 }) })
    expect(p.driftYards).toBe(8)
    expect(aimSide(p)).toBe('right')
    expect(describeWind(p)).toBe('10 mph from the right')
    expect(aimSide(playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ windMph: 2, windFromDeg: 90 }) }))).toBeUndefined()
  })

  it('works out the gusts into the wind, and flags strong wind', () => {
    const p = playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ windMph: 12, gustMph: 22, windFromDeg: 0 }) })
    expect(p.playsLike).toBe(168)
    // Halfway to the gust: 17 mph into you.
    expect(p.gustPlaysLike).toBe(176)
    expect(describeWind(p)).toBe('12 mph into you, gusts 22')
    expect(p.strongWind).toBe(false)
    // Downwind gusts don't make it longer.
    expect(playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ windMph: 12, gustMph: 22, windFromDeg: 180 }) }).gustPlaysLike).toBeUndefined()
    expect(playsLike({ yards: 150, shotBearingDeg: 0, weather: calm({ windMph: 22, windFromDeg: 0 }) }).strongWind).toBe(true)
  })

  it('knows when nothing changes', () => {
    expect(makesNoDifference(playsLike({ yards: 146, shotBearingDeg: 0, weather: calm({ windMph: 1 }), fromFt: 10, toFt: 12 }))).toBe(true)
    expect(makesNoDifference(playsLike({ yards: 146, shotBearingDeg: 0, weather: calm({ windMph: 10 }) }))).toBe(false)
  })
})

describe('weather service', () => {
  it('sends only a rough course location', () => {
    const url = weatherUrl([-77.061234, 34.694321])
    expect(url).toContain('latitude=34.69')
    expect(url).toContain('longitude=-77.06')
    expect(url).not.toContain('34.6943')
  })

  it('reads an Open-Meteo answer', () => {
    const w = parseWeather({
      current: { time: '2026-12-19T15:00', interval: 900, temperature_2m: 52.3, wind_speed_10m: 11.4, wind_direction_10m: 225, wind_gusts_10m: 19 },
    }, Date.parse('2026-12-19T15:05:00Z'))
    expect(w).toEqual({ windMph: 11.4, windFromDeg: 225, gustMph: 19, tempF: 52.3, at: Date.parse('2026-12-19T15:00:00Z') })
    // Nonsense extras are dropped rather than shown.
    const odd = parseWeather({ current: { wind_speed_10m: 5, wind_direction_10m: 370, temperature_2m: 9999, wind_gusts_10m: -3 } })
    expect(odd).toMatchObject({ windFromDeg: 10, tempF: undefined, gustMph: undefined })
  })

  it('ignores a broken answer', () => {
    expect(parseWeather(null)).toBeUndefined()
    expect(parseWeather({ current: { wind_speed_10m: 'x', wind_direction_10m: 10 } })).toBeUndefined()
    expect(parseWeather({ error: true, reason: 'nope' })).toBeUndefined()
  })
})

describe('elevation service', () => {
  it('reads a USGS answer, string or number', () => {
    expect(parseElevation({ value: '23.45' })).toBe(23.45)
    expect(parseElevation({ value: 12 })).toBe(12)
    expect(parseElevation({ value: -1000000 })).toBeUndefined()
    expect(parseElevation({})).toBeUndefined()
    expect(parseElevation('oops')).toBeUndefined()
  })

  it('looks each spot up once, sends it rounded, and waits before retrying a failure', async () => {
    const sent: LngLat[] = []
    let fail = true
    const cache = new ElevationCache(async (p) => {
      sent.push(p)
      if (fail) throw new Error('offline')
      return 30
    })
    const p: LngLat = [-77.0612345, 34.6987654]
    expect(await cache.get(p)).toBeUndefined()
    fail = false
    // Failed a moment ago: not asked again yet.
    expect(await cache.get(p)).toBeUndefined()
    expect(sent).toHaveLength(1)
    const q: LngLat = [-77.05, 34.69]
    const [a, b] = await Promise.all([cache.get(q), cache.get(q)])
    expect([a, b]).toEqual([30, 30])
    expect(await cache.get(q)).toBe(30)
    expect(sent).toHaveLength(2)
    expect(cache.peek(elevationKey(q))).toBe(30)
    // Your own position goes out rounded to 4 decimals (about 10 m).
    await cache.get([-77.0612345, 34.6987654], 4)
    expect(sent[2]).toEqual([-77.0612, 34.6988])
  })
})

describe('caddy advice with conditions', () => {
  const tee: LngLat = [-77.06, 34.69]
  const green = offset(tee, 152 * 0.9144, 0) // 152 yd due north
  const course: Course = {
    id: 'c', name: 'Test', center: tee, tees: ['White'], updatedAt: 0,
    nines: [{ name: 'Front', holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: 4, green: i === 0 ? { middle: green } : {} })) }],
  }
  const round: Round = { id: 'r', courseId: 'c', courseName: 'Test', nineOrder: [0], tee: 'White', startedAt: 0, scores: [], current: 0 }
  const view = holeView(round, course)
  // Stand 152 yd short of the green, off the tee box so Driver isn't forced.
  const player = offset(tee, 0, 0)
  const d = { ...defaults(), bag: defaultBag() }

  it('picks a club for the plays-like distance', () => {
    const still = caddyAdvice(d, view, player, 'good', undefined)
    expect(still.playsLike).toBeUndefined()
    expect(still.advice?.club?.name).toBe('7 Iron')
    // 10 mph straight into you: plays 167, a 6 iron.
    const windy = caddyAdvice(d, view, player, 'good', undefined, { weather: calm({ windMph: 10, windFromDeg: 0 }) })
    expect(windy.playsLike?.playsLike).toBe(167)
    expect(windy.advice?.club?.name).toBe('6 Iron')
  })

  it('ignores the wind when it is switched off', () => {
    const off = { ...d, settings: { ...d.settings, useWind: false, useTemperature: false } }
    const r = caddyAdvice(off, view, player, 'good', undefined, { weather: calm({ windMph: 10, windFromDeg: 0 }) })
    expect(r.playsLike).toBeUndefined()
    expect(r.advice?.club?.name).toBe('7 Iron')
  })

  it('says when wind data is missing', () => {
    const r = caddyAdvice(d, view, player, 'good', undefined, { fromFt: 0, toFt: 30 })
    expect(r.playsLike?.elevation).toBe(10)
    expect(r.missing).toEqual({ wind: true, temperature: true, elevation: false })
  })

  it('takes the longer club into the wind when between two', () => {
    // 156 yd into 4 mph would be "7 Iron or 6 Iron"; into 8 mph it plays 168-ish.
    const between = offset(tee, 0, 0)
    const g2 = offset(tee, 151 * 0.9144, 0)
    const c2 = { ...course, nines: [{ ...course.nines[0], holes: course.nines[0].holes.map((h, i) => (i === 0 ? { ...h, green: { middle: g2 } } : h)) }] }
    const v2 = holeView(round, c2)
    // 151 + 9 (6 mph into) = 160: between 7 Iron (155) and 6 Iron (165).
    const r = caddyAdvice(d, v2, between, 'good', undefined, { weather: calm({ windMph: 6, windFromDeg: 0 }) })
    expect(r.advice?.kind).toBe('between')
    expect(r.clubUp).toBe(true)
    expect(r.advice?.club?.name).toBe('6 Iron')
  })

  it('off the tee, talks about the driver instead of plays-like to the green', () => {
    const far = offset(tee, 380 * 0.9144, 0)
    const c3 = { ...course, nines: [{ ...course.nines[0], holes: course.nines[0].holes.map((h, i) => (i === 0 ? { ...h, tee, green: { middle: far } } : h)) }] }
    const r = caddyAdvice(d, holeView(round, c3), tee, 'good', undefined, { weather: calm({ windMph: 10, windFromDeg: 0 }) })
    expect(r.playsLike).toBeUndefined()
    expect(r.advice?.kind).toBe('driver')
    // 230 carry into 10 mph: about 207.
    expect(r.clubInWind?.carries).toBe(207)
  })
})
