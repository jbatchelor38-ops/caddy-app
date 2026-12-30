// @ts-expect-error The app's own types leave Node out; Vitest reads stylesheet imports as empty, so this reads the files.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { logoUrl } from '../domain/logo'
import { SCHEMES, schemeFor } from '../domain/scheme'
import { backupJson, parseBackup } from '../state/backup'
import { defaults, sanitize } from '../state/data'

type RGBA = [number, number, number, number]
const css = ['src/index.css', 'src/schemes.css'].map((f) => readFileSync(f, 'utf8') as string).join('\n')

/** The custom properties set by every rule with exactly this selector. */
function vars(selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of clean.matchAll(/(?:^|\n)([^{}\n]+) \{([^{}]*)\}/g)) {
    if (m[1].trim() !== selector) continue
    for (const v of m[2].matchAll(/--([\w-]+):\s*([^;]+);/g)) out[v[1]] = v[2].trim()
  }
  return out
}

function color(v: string): RGBA {
  const hex = /^#([0-9a-f]{6})$/i.exec(v)
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1) as RGBA
  const n = /^rgba\(([^)]+)\)$/.exec(v)
  if (!n) throw new Error(`Can't read the color ${v}`)
  return n[1].split(',').map(Number) as RGBA
}
const over = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as RGBA
function lum(c: RGBA): number {
  const [r, g, b] = c.slice(0, 3).map((x) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: RGBA, b: RGBA): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** What a scheme's variables come out to: light, dark, and on the course photos. */
function look(id: string, where: 'light' | 'dark' | 'photo'): Record<string, string> {
  const base = { ...vars(':root'), ...(id === 'green' ? {} : vars(`:root[data-scheme='${id}']`)) }
  if (where === 'light') return base
  if (where === 'dark') return { ...base, ...vars(":root[data-theme='dark']"), ...(id === 'green' ? {} : vars(`:root[data-scheme='${id}'][data-theme='dark']`)) }
  return { ...base, ...vars('.photo-scope'), ...(id === 'green' ? {} : vars(`:root[data-scheme='${id}'] .photo-scope`)) }
}

const WHITE: RGBA = [255, 255, 255, 1]
/** A mid-bright patch of a course photo, behind the smoky cards. */
const PHOTO: RGBA = [120, 130, 110, 1]

describe('color schemes', () => {
  for (const { id, name } of SCHEMES) {
    for (const where of ['light', 'dark', 'photo'] as const) {
      it(`${name} is readable (${where})`, () => {
        const v = look(id, where)
        const card = over(color(v.card), PHOTO)
        const on = (tint: string) => over(color(v[tint]), card)
        const pairs: [string, RGBA, RGBA][] = [
          ['white on the main color', WHITE, color(v.green)],
          ['main text on a card', color(v['green-text']), card],
          ['strong text on the main tint', color(v['attack-text']), on('green-tint')],
          ['main text on the main tint', color(v['green-text']), on('green-tint')],
          ['text on the accent tint', color(v['on-gold']), on('gold-tint')],
          ['text on the solid accent', color(v['gold-ink']), color(v.gold)],
          ['chip text on the solid accent', color('#1d1a10'), color(v.gold)],
          ['tracked numbers on a card', color(v['mine-text']), card],
        ]
        if (where !== 'photo') pairs.push(['main text on the page', color(v['green-text']), color(v.bg)])
        const weak = pairs.map(([what, a, b]) => [what, Math.round(contrast(a, b) * 100) / 100] as const).filter(([, c]) => c < 4.5)
        expect(weak).toEqual([])
      })
    }
  }

  it('sets the same colors in every scheme, and never the ones with a meaning', () => {
    for (const { id } of SCHEMES.slice(1)) {
      for (const sel of [`:root[data-scheme='${id}']`, `:root[data-scheme='${id}'][data-theme='dark']`, `:root[data-scheme='${id}'] .photo-scope`]) {
        const names = Object.keys(vars(sel))
        expect(names).toEqual(expect.arrayContaining(['green', 'green-tint', 'green-text', 'attack-text', 'gold-tint', 'on-gold', 'bar-fill']))
        expect(names.filter((n) => /^(good|fair|red|orange|warn|blue)/.test(n))).toEqual([])
      }
    }
  })

  it('shows the white caddy on both halves of the logo, in every scheme', () => {
    const gold = contrast(WHITE, color(SCHEMES[0].badge[0]))
    for (const s of SCHEMES) {
      expect(contrast(WHITE, color(s.deep))).toBeGreaterThan(4.5)
      // At least as clear as on the original gold.
      for (const c of s.badge) expect(contrast(WHITE, color(c))).toBeGreaterThanOrEqual(gold)
      const svg = decodeURIComponent(logoUrl(s))
      for (const c of [s.deep, ...s.badge]) expect(svg).toContain(c)
    }
  })

  it('keeps white and accent text readable on the recap card', () => {
    for (const s of SCHEMES) {
      for (const bg of [s.main, s.deep]) {
        expect(contrast(WHITE, color(bg))).toBeGreaterThan(4.5)
        expect(contrast(color(s.accent), color(bg))).toBeGreaterThan(4.5)
      }
    }
  })
})

describe('saving the color scheme', () => {
  it('starts green and gold, and keeps only schemes it knows', () => {
    expect(schemeFor(defaults().settings.scheme).id).toBe('green')
    expect(sanitize({ settings: { scheme: 'plum' } }).data.settings.scheme).toBe('plum')
    expect(sanitize({ settings: { scheme: 'neon' } }).data.settings.scheme).toBeUndefined()
    expect(schemeFor(sanitize({ settings: {} }).data.settings.scheme).id).toBe('green')
  })
  it('comes back with a backup', () => {
    const d = defaults()
    expect(parseBackup(backupJson({ ...d, settings: { ...d.settings, scheme: 'navy' } })).data.settings.scheme).toBe('navy')
  })
})
