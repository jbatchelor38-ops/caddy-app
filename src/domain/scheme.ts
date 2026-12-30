/**
 * Color schemes. A scheme changes the app's two brand colors: the main one
 * (buttons, links, switches) and the accent (the selected tab, highlights).
 * Colors that mean something stay put in every scheme: green for good, gold
 * for fair, orange and red for careful, and everything on the hole map.
 * The colors themselves are in schemes.css.
 */
export type SchemeId = 'green' | 'navy' | 'teal' | 'plum' | 'copper'

export interface Scheme {
  id: SchemeId
  name: string
  /** The main and accent colors, for the picker and the recap card. */
  main: string
  accent: string
  /** Behind everything on the recap card. */
  deep: string
  /** The bright half of the logo, top to bottom: dark enough for the white caddy to show. */
  badge: [string, string]
}

/** Green and gold, the app's own colors, come first and are the default. */
export const SCHEMES: readonly Scheme[] = [
  { id: 'green', name: 'Green & Gold', main: '#0b4a2b', accent: '#e3b92a', deep: '#03301b', badge: ['#ddb10c', '#b3850a'] },
  { id: 'navy', name: 'Navy & Sky', main: '#173f73', accent: '#7cc0f0', deep: '#0a2344', badge: ['#4f9bd8', '#2f74ad'] },
  { id: 'teal', name: 'Teal & Sand', main: '#0b5560', accent: '#dcc08c', deep: '#04323a', badge: ['#c9a561', '#9a7636'] },
  { id: 'plum', name: 'Plum & Pink', main: '#6a2358', accent: '#f0a3c4', deep: '#3b0f30', badge: ['#e07fab', '#b44f7f'] },
  { id: 'copper', name: 'Charcoal & Copper', main: '#3a3d42', accent: '#d99a6c', deep: '#1f2124', badge: ['#cf8a58', '#9c5c31'] },
]

export const isScheme = (v: unknown): v is SchemeId => SCHEMES.some((s) => s.id === v)
export const schemeFor = (id?: SchemeId): Scheme => SCHEMES.find((s) => s.id === id) ?? SCHEMES[0]
