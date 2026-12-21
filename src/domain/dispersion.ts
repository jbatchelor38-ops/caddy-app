/**
 * Where a club's shots finish against where you aimed: the miss pattern,
 * for the picture on a club's page.
 */
import { measureShot } from './learning'
import type { Shot } from './types'

/** Within this many yards of the aim line (or the aim distance) counts as on it. */
export const ON_LINE_YARDS = 8
/** Fewer aimed shots than this and no pattern is named. */
export const MIN_PATTERN_SHOTS = 5

export interface Dispersion {
  /** Yards right (+) or left (−), and past (+) or short (−), per counted shot. */
  points: { x: number; y: number }[]
  left: number
  right: number
  onLine: number
  short: number
  long: number
  /** Neither short nor long. */
  pinHigh: number
  /** Yards from the middle to the edge of the picture. */
  scale: number
  /** One line on the pattern, when there are enough shots to say one. */
  verdict?: string
}

export function dispersion(shots: Shot[]): Dispersion {
  const points: { x: number; y: number }[] = []
  for (const s of shots) {
    if (s.excluded) continue
    const r = measureShot(s)
    if (r?.lateral === undefined || r.depth === undefined) continue
    points.push({ x: r.lateral, y: r.depth })
  }
  const left = points.filter((p) => p.x < -ON_LINE_YARDS).length
  const right = points.filter((p) => p.x > ON_LINE_YARDS).length
  const short = points.filter((p) => p.y < -ON_LINE_YARDS).length
  const long = points.filter((p) => p.y > ON_LINE_YARDS).length
  const far = points.reduce((m, p) => Math.max(m, Math.abs(p.x), Math.abs(p.y)), 0)
  // Round the edge up to a tidy number, at least 20 yd so a tight group looks tight.
  const scale = Math.max(20, Math.ceil(far / 10) * 10)
  return { points, left, right, onLine: points.length - left - right, short, long, pinHigh: points.length - short - long, scale, verdict: verdict(points.length, left, right, short, long) }
}

function verdict(n: number, left: number, right: number, short: number, long: number): string | undefined {
  if (n < MIN_PATTERN_SHOTS) return undefined
  const parts: string[] = []
  if (left >= 2 * Math.max(right, 1) && left / n >= 0.35) parts.push('miss left')
  else if (right >= 2 * Math.max(left, 1) && right / n >= 0.35) parts.push('miss right')
  if (short >= 2 * Math.max(long, 1) && short / n >= 0.35) parts.push('come up short')
  else if (long >= 2 * Math.max(short, 1) && long / n >= 0.35) parts.push('fly long')
  if (!parts.length) return 'No strong pattern: your misses go both ways.'
  return `You usually ${parts.join(' and ')} with this club.`
}
