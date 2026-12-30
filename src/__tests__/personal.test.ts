import { describe, expect, it } from 'vitest'
import { fitInside, keepBrightness } from '../domain/brightness'
import { MAX_CADDY_NAME, caddyName, cleanCaddyName, yourCaddy } from '../domain/persona'
import { backupJson, parseBackup } from '../state/backup'
import { defaults, sanitize } from '../state/data'

describe('your caddy\u2019s name', () => {
  it('tidies what you type', () => {
    expect(cleanCaddyName('  Big   Lou ')).toBe('Big Lou')
    expect(cleanCaddyName('   ')).toBeUndefined()
    expect(cleanCaddyName(7)).toBeUndefined()
    expect([...cleanCaddyName('⛳'.repeat(40))!]).toHaveLength(MAX_CADDY_NAME)
  })
  it('falls back to the usual words', () => {
    const s = defaults().settings
    expect(caddyName(s)).toBe('Caddy')
    expect(yourCaddy(s)).toBe('your caddy')
    expect(yourCaddy({ ...s, caddyName: 'Lou' })).toBe('Lou')
  })
})

describe('saving the personal settings', () => {
  it('keeps good ones, drops the rest, and comes back with a backup', () => {
    const settings = { ...defaults().settings, caddyName: 'Lou', brief: true, bigYards: 'front' as const, persona: 'joker' as const }
    expect(parseBackup(backupJson({ ...defaults(), settings })).data.settings).toMatchObject({ caddyName: 'Lou', brief: true, bigYards: 'front', persona: 'joker' })
    const bad = sanitize({ settings: { caddyName: {}, brief: 'yes', bigYards: 'middle' } }).data.settings
    expect(bad).toEqual(defaults().settings)
  })
})

describe('your own background photo', () => {
  it('darkens a bright photo and leaves a dark one alone', () => {
    expect(keepBrightness([])).toBe(1)
    expect(keepBrightness(Array(144).fill(60))).toBe(1)
    // A white wall comes down to about the brightness of the app's own photos.
    expect(255 * keepBrightness(Array(144).fill(255))).toBeLessThan(90)
    // One bright patch in a dark photo is brought down, not ignored.
    expect(255 * keepBrightness([...Array(143).fill(20), 255])).toBeLessThan(192)
  })
  it('shrinks a big photo without stretching it', () => {
    expect(fitInside(4000, 3000, 1800)).toEqual({ w: 1800, h: 1350 })
    expect(fitInside(800, 600, 1800)).toEqual({ w: 800, h: 600 })
  })
})
