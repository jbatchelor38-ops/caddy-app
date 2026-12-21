import { describe, expect, it } from 'vitest'
import { isGreenInRegulation, missedGreen, totals } from '../domain/scoring'
import type { Hole } from '../domain/types'

const par4 = { number: 1, par: 4, green: {} } as unknown as Hole

describe('green in regulation answer', () => {
  it('works it out from strokes and putts when not tapped', () => {
    expect(isGreenInRegulation(par4, { strokes: 4, putts: 2 })).toBe(true)
    expect(isGreenInRegulation(par4, { strokes: 5, putts: 2 })).toBe(false)
  })
  it('lets the tapped answer win', () => {
    expect(isGreenInRegulation(par4, { strokes: 5, putts: 2, green: 'hit' })).toBe(true)
    expect(isGreenInRegulation(par4, { strokes: 4, putts: 2, green: 'short' })).toBe(false)
    expect(missedGreen(par4, { strokes: 5, green: 'long' })).toBe(true)
    expect(missedGreen(par4, { strokes: 4, green: 'hit' })).toBe(false)
  })
  it('counts a tapped answer in the totals without putts', () => {
    const t = totals([par4, par4], [{ strokes: 4, green: 'hit' }, { strokes: 5, green: 'short' }])
    expect(t.girChances).toBe(2)
    expect(t.greensInReg).toBe(1)
  })
})
