/**
 * How much to darken a photo so white text reads over it. The app's own course
 * photos were picked for this; yours could be a bright sky or a white wall.
 */

/** Darkest and brightest limits (0 to 255), a little above the app's own photos. */
const MOST = { bright: 145, average: 88, top: 190 }

/** The share of its own brightness to keep, from the brightness of patches across the photo. 1 leaves it alone. */
export function keepBrightness(patches: number[]): number {
  if (!patches.length) return 1
  const sorted = [...patches].sort((a, b) => a - b)
  const bright = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))]
  const average = patches.reduce((n, x) => n + x, 0) / patches.length
  const keep = Math.min(1, MOST.bright / Math.max(bright, 1), MOST.average / Math.max(average, 1), MOST.top / Math.max(sorted[sorted.length - 1], 1))
  return Math.round(keep * 100) / 100
}

/** Fits a photo inside a box without stretching it, and never makes it bigger. */
export function fitInside(w: number, h: number, box: number): { w: number; h: number } {
  const s = Math.min(1, box / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }
}
