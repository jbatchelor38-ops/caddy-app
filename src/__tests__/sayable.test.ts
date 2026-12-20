import { describe, expect, it } from 'vitest'
import { sayable } from '../domain/sayable'

describe('reading the caddy aloud', () => {
  it('says clubs, units and ranges the way a caddy would', () => {
    expect(sayable('PW. Plays like 112 yd: water 140–152 yd, OB left.')).toBe('pitching wedge. Plays like 112 yards, water 140 to 152 yards, out of bounds left.')
    expect(sayable('Aim 6 m left (you miss right).')).toBe('Aim 6 meters left, you miss right.')
    expect(sayable('Strokes gained \u22121.4, putting +0.6')).toBe('Strokes gained minus 1.4, putting plus 0.6')
    expect(sayable('56° Wedge or SW')).toBe('56 degree Wedge or sand wedge')
  })

  it('pauses where a caddy would, instead of running words together', () => {
    expect(sayable('Hybrid (lay up short of the water) then a wedge.')).toBe('Hybrid, lay up short of the water, then a wedge.')
    expect(sayable('Fairways hit 45% — better than last month.')).toBe('Fairways hit 45 percent, better than last month.')
    expect(sayable('Aim left (miss is right)')).toBe('Aim left, miss is right.')
  })
})
