import type { BallLie, GreenPoints, Hazard, HazardKind, LngLat } from './types'
import { bearingBetween, offset, trueMiddle, yardsBetween, METERS_PER_YARD } from '../geo/geo'
import { alongAcross, HAZARD_NAMES } from './strategy'

/** Trouble within this many yards of the green's edge is worth naming. */
const NEAR_GREEN = 20
/** Greens are rarely wider than this from the middle; only the depth is mapped. */
const HALF_WIDTH = 15

export type GreenSide = 'short' | 'long' | 'left' | 'right'

export interface GreenRead {
  /** The pin, or the middle until you move it. */
  pin: LngLat
  moved: boolean
  /** Yards from the front edge to the back edge, and to the pin, when both edges are mapped. */
  depth?: number
  pinOn?: number
  /** Yards the pin sits past (+) or short of (−) the middle, and right (+) or left (−) of it. */
  past: number
  across: number
  /** Mapped trouble around the green, by side. */
  trouble: { side: GreenSide; kind: HazardKind }[]
  /** Where to land it, and why. A rule of thumb: only the depth of the green is known. */
  safe: LngLat
  advice: string
}

/** Off the edge by no more than this is the fringe, as near as GPS can say. */
export const FRINGE_YARDS = 5
/** The putter is worth offering this far off the edge, when the grass is short. */
export const PUTTER_YARDS = 15

/** Yards off the edge of the green (0 or less is on it), as near as the mapped depth can say: greens are often narrower than they are deep. */
export function offGreen(green: GreenPoints, p: LngLat): number | undefined {
  const middle = trueMiddle(green)
  if (!middle) return undefined
  const half = Math.min(...[green.front, green.back].map((e) => (e ? yardsBetween(middle, e) : 12)))
  return yardsBetween(middle, p) - Math.max(half, 8) - 2
}

/** On the putting surface. */
export function onGreen(green: GreenPoints, p: LngLat): boolean {
  const off = offGreen(green, p)
  return off !== undefined && off <= 0
}

/** Close enough to putt, and nothing you've said about the lie rules it out. */
export function canPutt(green: GreenPoints, p: LngLat, lie: BallLie | undefined, within = PUTTER_YARDS): boolean {
  const off = offGreen(green, p)
  return off !== undefined && off <= within && (lie === undefined || lie === 'fairway')
}

/** Keeps a dropped pin on or right by the green. */
export function clampPin(green: GreenPoints, p: LngLat): LngLat | undefined {
  const middle = trueMiddle(green)
  if (!middle) return undefined
  const max = Math.max(HALF_WIDTH, ...[green.front, green.back].map((e) => (e ? yardsBetween(middle, e) : 0))) + 8
  const d = yardsBetween(middle, p)
  return d <= max ? p : offset(middle, max * METERS_PER_YARD, bearingBetween(middle, p))
}

/** What's around the green as you look at it from `from`, and the sensible place to land. */
export function readGreen(from: LngLat, green: GreenPoints, hazards: Hazard[] | undefined, moved?: LngLat): GreenRead | undefined {
  const middle = trueMiddle(green)
  if (!middle) return undefined
  const pin = moved ?? middle
  const toMiddle = yardsBetween(from, middle)
  const rel = (p: LngLat) => {
    const { along, across } = alongAcross(from, middle, p)
    return { past: along - toMiddle, across }
  }
  // Standing on the middle there is no line of play to measure along.
  const at = toMiddle < 1 ? { past: 0, across: 0 } : rel(pin)
  const front = green.front && toMiddle >= 1 ? rel(green.front).past : undefined
  const back = green.back && toMiddle >= 1 ? rel(green.back).past : undefined
  const sized = front !== undefined && back !== undefined && back - front >= 5
  const near = front ?? -HALF_WIDTH
  const far = back ?? HALF_WIDTH

  const trouble: GreenRead['trouble'] = []
  if (toMiddle >= 1)
    for (const h of hazards ?? []) {
      // Ends and points between them: a long creek can pass the green in its middle.
      const pts = h.b ? Array.from({ length: 9 }, (_, i): LngLat => [h.a[0] + ((h.b![0] - h.a[0]) * i) / 8, h.a[1] + ((h.b![1] - h.a[1]) * i) / 8]) : [h.a]
      for (const p of pts) {
        const r = rel(p)
        let side: GreenSide | undefined
        if (Math.abs(r.across) <= HALF_WIDTH - 5) side = r.past <= near + 2 && r.past >= near - NEAR_GREEN ? 'short' : r.past >= far - 2 && r.past <= far + NEAR_GREEN ? 'long' : undefined
        else if (Math.abs(r.across) <= HALF_WIDTH + NEAR_GREEN && r.past >= near - 8 && r.past <= far + 8) side = r.across > 0 ? 'right' : 'left'
        if (side && !trouble.some((t) => t.side === side && t.kind === h.kind)) trouble.push({ side, kind: h.kind })
      }
    }

  const bad = (s: GreenSide) => trouble.some((t) => t.side === s && t.kind !== 'trees')
  const sideways = bad('left') === bad('right') ? 0 : bad('left') ? 4 : -4
  const deep = bad('short') === bad('long') ? 0 : bad('short') ? 3 : -3
  const dir = toMiddle >= 1 ? bearingBetween(from, middle) : 0
  let safe = middle
  if (sideways) safe = offset(safe, 4 * METERS_PER_YARD, dir + (sideways > 0 ? 90 : -90))
  if (deep) safe = offset(safe, 3 * METERS_PER_YARD, deep > 0 ? dir : dir + 180)

  const lean = [deep > 0 ? 'long' : deep < 0 ? 'short' : '', sideways > 0 ? 'right' : sideways < 0 ? 'left' : ''].filter(Boolean)
  const names = trouble.filter((t) => t.kind !== 'trees').map((t) => `${HAZARD_NAMES[t.kind].toLowerCase()} ${t.side}`)
  const why = names.length ? `${names.join(', ')}` : ''
  let advice = `Play for the middle${lean.length ? `, a touch ${lean.join(' and ')}` : ''}${why ? `: ${why}.` : '.'}`
  // A pin on the same side as the trouble is the one not to chase.
  const tucked =
    (at.across >= 3 && bad('right')) || (at.across <= -3 && bad('left')) || (at.past >= 4 && bad('long')) || (at.past <= -4 && bad('short'))
  if (tucked) advice += ' The pin is on the trouble side, so don\u2019t chase it.'
  return {
    pin,
    moved: Boolean(moved),
    ...(sized ? { depth: back - front, pinOn: Math.max(0, Math.min(back - front, at.past - front)) } : {}),
    past: at.past,
    across: at.across,
    trouble,
    safe,
    advice,
  }
}
