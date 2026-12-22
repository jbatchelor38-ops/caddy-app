import { describe, expect, it } from 'vitest'
import { STAR_HILL_MAP } from '../data/starHillMap'
import type { LngLat } from '../domain/types'
import { frameView } from '../geo/frame'
import { bearingBetween } from '../geo/geo'

const size = { width: 476, height: 669 }
const pad = { top: 40, bottom: 40, left: 40, right: 40 }

/** Where a point lands on screen, worked out separately from the code under test. */
function onScreen(p: LngLat, v: { center: LngLat; zoom: number }, bearing: number): [number, number] {
  const k = 512 * 2 ** v.zoom
  const merc = ([lng, lat]: LngLat) => [(lng / 360) * k, (-Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * k]
  const [a, b] = [merc(p), merc(v.center)]
  const [dx, dy] = [a[0] - b[0], a[1] - b[1]]
  const t = (-bearing * Math.PI) / 180
  return [size.width / 2 + dx * Math.cos(t) - dy * Math.sin(t), size.height / 2 + dx * Math.sin(t) + dy * Math.cos(t)]
}

describe('framing a hole', () => {
  it('fills the space with every Star Hill hole, whichever way it runs', () => {
    for (const nine of STAR_HILL_MAP) for (const h of nine.holes) {
      const { tee, fairway, green } = h
      if (!tee || !green.middle) continue
      const pts = [tee, fairway, green.middle, green.back].filter((p) => p !== undefined)
      const bearing = bearingBetween(tee, green.middle)
      const v = frameView(pts, bearing, size, pad, 18.5)!
      const at = pts.map((p) => onScreen(p, v, bearing))
      for (const [x, y] of at) {
        expect(x).toBeGreaterThan(39)
        expect(x).toBeLessThan(size.width - 39)
        expect(y).toBeGreaterThan(39)
        expect(y).toBeLessThan(size.height - 39)
      }
      // The tee is at the bottom, and the hole reaches both ends unless it's too short to zoom further.
      expect(Math.max(...at.map((p) => p[1]))).toBeCloseTo(onScreen(tee, v, bearing)[1], 0)
      if (v.zoom < 18.5) expect(onScreen(tee, v, bearing)[1]).toBeGreaterThan(size.height - 42)
    }
  })

  it('stops at the closest zoom, and gives up when there is no room', () => {
    expect(frameView([[-77, 34]], 0, size, pad, 18.5)).toMatchObject({ zoom: 18.5 })
    expect(frameView([[-77, 34]], 0, { width: 60, height: 60 }, pad, 18.5)).toBeUndefined()
    expect(frameView([], 0, size, pad, 18.5)).toBeUndefined()
  })
})
