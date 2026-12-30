import { describe, expect, it } from 'vitest'
import { holeAtSunset, holesBeforeSunset, sunsetAt } from '../domain/daylight'
import { otherTee } from '../domain/quickScore'
import type { Hole, LngLat } from '../domain/types'
import { METERS_PER_YARD, offset } from '../geo/geo'

const starHill: LngLat = [-77.066, 34.706]
const min = 60_000
const near = (a: number | undefined, b: number, within = 4) => expect(Math.abs(a! - b) / min).toBeLessThan(within)

describe('sunset, worked out on the phone', () => {
  it('matches a year of known times', () => {
    // Greenwich equinox and solstices, from the almanac (UTC).
    near(sunsetAt([0, 51.48], Date.UTC(2026, 5, 21, 12)), Date.UTC(2026, 5, 21, 20, 21))
    near(sunsetAt([0, 51.48], Date.UTC(2026, 11, 21, 12)), Date.UTC(2026, 11, 21, 15, 53))
    near(sunsetAt([0, 0], Date.UTC(2026, 2, 20, 12)), Date.UTC(2026, 2, 20, 18, 11))
  })
  it('is the golfer\u2019s own day, morning to night', () => {
    const am = sunsetAt(starHill, Date.UTC(2026, 11, 30, 12))!
    expect(sunsetAt(starHill, Date.UTC(2026, 11, 30, 21))).toBe(am)
    expect(sunsetAt(starHill, Date.UTC(2026, 11, 31, 2))).toBe(am)
    // Around 5 in the afternoon, Eastern.
    near(am, Date.UTC(2026, 11, 30, 22, 5), 12)
  })
  it('has none in a polar summer', () => {
    expect(sunsetAt([20, 75], Date.UTC(2026, 5, 21, 12))).toBeUndefined()
  })
  it('counts the holes that fit, and says nothing when they all do', () => {
    expect(holesBeforeSunset(180 * min, 0, 18)).toBe(12)
    expect(holesBeforeSunset(180 * min, 0, 9)).toBeUndefined()
    expect(holesBeforeSunset(0, 5 * min, 18)).toBeUndefined()
  })
  it('uses the pace you have kept', () => {
    const p = { startedAt: 0, now: 100 * min, sunset: 200 * min, idx: 5, holes: 18 }
    expect(holeAtSunset(p)).toBe(11)
    expect(holeAtSunset({ ...p, holes: 9 })).toBeUndefined()
    expect(holeAtSunset({ ...p, idx: 2 })).toBeUndefined()
    expect(holeAtSunset({ ...p, now: 300 * min })).toBeUndefined()
    expect(holeAtSunset({ ...p, startedAt: -900 * min })).toBeUndefined()
  })
})

describe('standing on another hole\u2019s tee', () => {
  const at = (x: number, y = 0): LngLat => offset(offset(starHill, y * METERS_PER_YARD, 0), x * METERS_PER_YARD, 90)
  const holes: Hole[] = [0, 200, 400, 600].map((x, i) => ({ number: i + 1, par: 4, tee: at(x), green: { middle: at(x + 50, 350) } }))
  it('finds it, skips scored ones, and leaves you alone elsewhere', () => {
    expect(otherTee(at(603), holes, 0, [])).toBe(3)
    expect(otherTee(at(603), holes, 0, [{}, {}, {}, { strokes: 4 }])).toBeUndefined()
    expect(otherTee(at(500), holes, 0, [])).toBeUndefined()
    expect(otherTee(at(2), holes, 0, [])).toBeUndefined()
  })
  it('isn\u2019t fooled by a nine played twice', () => {
    expect(otherTee(at(2), [...holes, ...holes], 0, [])).toBeUndefined()
    expect(otherTee(at(2), [...holes, ...holes], 4, [{ strokes: 4 }])).toBeUndefined()
  })
})
