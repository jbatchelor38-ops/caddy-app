import { describe, expect, it } from 'vitest'
import { bagFromSeven } from '../domain/setup'
import { defaults } from '../state/data'
import { needsSetup } from '../state/setup'

describe('the welcome', () => {
  it('never greets a phone that has a golfer\u2019s data on it', () => {
    const fresh = defaults()
    expect(needsSetup(fresh)).toBe(true)
    // Any one of these is somebody's app: it opens as it always has.
    expect(needsSetup({ ...fresh, bag: bagFromSeven(148, fresh.bag) })).toBe(false)
    expect(needsSetup({ ...fresh, history: [{ id: 'a', source: '18birdies', at: 1, courseName: 'Test Links', holeStrokes: [], strokes: 90 }] })).toBe(false)
    expect(needsSetup({ ...fresh, settings: { ...fresh.settings, setupDone: true } })).toBe(false)
  })
  it('still greets someone who only picked colors before closing the app', () => {
    const d = defaults()
    expect(needsSetup({ ...d, settings: { ...d.settings, scheme: 'navy', caddyName: 'Lou', units: 'meters' } })).toBe(true)
  })
})
