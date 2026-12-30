import type { SchemeId } from '../domain/scheme'
import type { Appearance } from '../domain/types'

/**
 * Light/dark theme. The choice is mirrored to localStorage so index.html can
 * set it before the app loads (no white flash at night). The real setting
 * lives with the other settings in IndexedDB.
 */
export const THEME_KEY = 'caddy-appearance'
export const SCHEME_KEY = 'caddy-scheme'
const COLORS = { light: '#f2f2f7', dark: '#000000' }

const darkQuery = () =>
  typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : undefined

export function resolveTheme(appearance: Appearance, systemDark: boolean): 'light' | 'dark' {
  return appearance === 'auto' ? (systemDark ? 'dark' : 'light') : appearance
}

function apply(theme: 'light' | 'dark') {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLORS[theme])
}

/** Apply the setting now and keep following the phone while it's Auto. Returns a cleanup. */
export function watchTheme(appearance: Appearance): () => void {
  try {
    localStorage.setItem(THEME_KEY, appearance)
  } catch {
    // Private mode or storage full: the theme still works, it may just flash on start.
  }
  const q = darkQuery()
  const update = () => apply(resolveTheme(appearance, q?.matches ?? false))
  update()
  if (appearance !== 'auto' || !q) return () => {}
  q.addEventListener('change', update)
  return () => q.removeEventListener('change', update)
}

/** Use a color scheme (schemes.css), mirrored to localStorage for the first paint like the theme. */
export function applyScheme(scheme: SchemeId = 'green'): void {
  document.documentElement.dataset.scheme = scheme
  try {
    localStorage.setItem(SCHEME_KEY, scheme)
  } catch {
    // Same as above: it may just start in green for a moment.
  }
}
