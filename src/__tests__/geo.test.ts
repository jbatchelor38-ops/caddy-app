import { describe, expect, it } from 'vitest'
import { frontBackFromPolygon, greenMiddle, offset, yardsBetween } from '../geo/geo'
import type { LngLat } from '../domain/types'

const tee: LngLat = [-77.0585, 34.7035]

describe('distances', () => {
  it('measures a known offset in yards', () => {
    const p = offset(tee, 150 * 0.9144, 45)
    expect(yardsBetween(tee, p)).toBeCloseTo(150, 1)
  })

  it('uses halfway between front and back when middle is not set', () => {
    const front = offset(tee, 300, 0)
    const back = offset(tee, 330, 0)
    const mid = greenMiddle({ front, back })!
    expect(yardsBetween(tee, mid) * 0.9144).toBeCloseTo(315, 0)
  })
})

describe('front and back from a green outline', () => {
  it('finds the near and far edge along the line of play', () => {
    const centre = offset(tee, 350, 0) // green straight north of the tee
    // A 30 m deep, 20 m wide box around the centre.
    const ring: LngLat[] = [
      offset(offset(centre, 15, 0), 10, 270),
      offset(offset(centre, 15, 0), 10, 90),
      offset(offset(centre, 15, 180), 10, 90),
      offset(offset(centre, 15, 180), 10, 270),
    ]
    const g = frontBackFromPolygon(ring, tee)
    const m = (p: LngLat) => yardsBetween(tee, p) * 0.9144
    expect(m(g.front)).toBeCloseTo(335, 0)
    expect(m(g.back)).toBeCloseTo(365, 0)
  })
})

describe('far from the hole', () => {
  it('says miles or kilometres instead of a huge yardage', async () => {
    const { distanceFrom } = await import('../ui/format')
    const green: [number, number] = [-77.0585, 34.7035]
    const home: [number, number] = [-77.0585, 34.745] // about 2.9 miles north
    expect(distanceFrom(home, green, 'yards', 'you')).toMatch(/^2\.\d mi from you$/)
    expect(distanceFrom(home, green, 'meters', 'Millport')).toMatch(/^4\.\d km from Millport$/)
    expect(distanceFrom([-77.0585, 34.9], green, 'yards', 'you')).toMatch(/^1\d mi from you$/)
  })
})
