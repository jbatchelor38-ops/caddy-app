import { bearingBetween, offset, METERS_PER_YARD } from '../geo/geo'
import { MIN_AIMED, middleOf } from './learning'
import type { ClubStats } from './learning'
import { rollYards } from './strategy'
import type { Club, LngLat } from './types'

/**
 * Where a clean strike with this club will probably finish: an oval around
 * the likely spot, for the map and for judging risk. Its size comes from
 * your own shots once there are enough of them. Until then it's a wide,
 * rough guess, and says so. Mishits aren't in it: they're counted separately.
 */
export interface LandingArea {
  /** Middle of the oval: yards along the line you aim down, and right (+) or left (−) of it. */
  along: number
  across: number
  /** Half its depth and half its width, in yards. */
  depth: number
  width: number
  /** 'yours': depth and width both from your shots. 'part': only the depth. 'guess': neither. */
  source: 'yours' | 'part' | 'guess'
  /** Your shots behind it. */
  shots: number
  /** Of your aimed shots, how many would have finished inside. Only when it's yours. */
  inside?: number
}

/**
 * Half the usual width and depth, as a share of the distance, for a mid to
 * high handicapper. A rule of thumb on the wide side (a 150-yard iron ends up
 * in a patch about 36 yards wide and 30 deep), not a measurement.
 */
const GUESS_WIDTH = 0.12
const GUESS_DEPTH = 0.1
/** GPS alone is off by a few yards at each end, so no pattern is tighter than this. */
const LEAST_YARDS = 5
/** An oval this many standard deviations each way holds about two of three shots. */
const TWO_THIRDS = 1.5
/** With fewer shots than this the pattern isn't settled, so it's drawn wider. */
const SETTLED_SHOTS = 20
const UNSETTLED = 1.2

export interface LandingInput {
  club: Club
  stats: ClubStats | undefined
  /** Yards today's wind, air and slope add to this club's distance (or take off). */
  help?: number
  /** Yards the crosswind pushes the ball right (+) or left (−). */
  drift?: number
  /** Share of the distance you get from this lie. */
  lieFactor?: number
}

const sd = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))
}

export function landingArea({ club, stats, help = 0, drift = 0, lieFactor = 1 }: LandingInput): LandingArea {
  const counted = stats?.counted ?? []
  const aimed = counted.filter((r) => r.lateral !== undefined)
  const ownDepth = counted.length >= MIN_AIMED
  const ownWidth = aimed.length >= MIN_AIMED
  const size = (xs: number[]) => Math.max(LEAST_YARDS, sd(xs) * TWO_THIRDS * (xs.length < SETTLED_SHOTS ? UNSETTLED : 1))
  const stocks = counted.map((r) => r.stock)
  // GPS measures where the ball stopped, so roll is already in your own shots.
  const usual = ownDepth ? middleOf(stocks) : club.carry + rollYards(club)
  const along = Math.max(usual * lieFactor + help, 1)
  const depth = ownDepth ? size(stocks) : Math.max(LEAST_YARDS, usual * GUESS_DEPTH)
  const lats = aimed.map((r) => r.lateral!)
  const lean = ownWidth ? middleOf(lats) : 0
  const width = ownWidth ? size(lats) : Math.max(LEAST_YARDS, usual * GUESS_WIDTH)
  const area: LandingArea = {
    along,
    across: lean + drift,
    depth,
    width,
    source: ownDepth && ownWidth ? 'yours' : ownDepth ? 'part' : 'guess',
    shots: ownDepth ? counted.length : 0,
  }
  if (area.source === 'yours') {
    area.shots = aimed.length
    area.inside = aimed.filter((r) => ((r.stock - usual) / depth) ** 2 + ((r.lateral! - lean) / width) ** 2 <= 1).length
  }
  return area
}

/** The oval as a closed ring on the map, for a ball played from `from` straight at `aim`. */
export function landingRing(area: LandingArea, from: LngLat, aim: LngLat, points = 48): LngLat[] {
  const line = bearingBetween(from, aim)
  const ring: LngLat[] = []
  for (let i = 0; i < points; i++) {
    const t = (i / points) * 2 * Math.PI
    const on = offset(from, (area.along + area.depth * Math.cos(t)) * METERS_PER_YARD, line)
    ring.push(offset(on, (area.across + area.width * Math.sin(t)) * METERS_PER_YARD, line + 90))
  }
  ring.push(ring[0])
  return ring
}

/** What the oval is drawn from, in a sentence. */
export function landingWords(a: LandingArea, clubName: string): string {
  if (a.source === 'yours') return `From your own clean ${clubName} shots: ${a.inside} of ${a.shots} finished in an area this size.`
  if (a.source === 'part') return `Its length is from ${a.shots} of your clean ${clubName} shots. Its width is a rough guess until ${MIN_AIMED} of them have a target.`
  return `A rough guess on the wide side: the caddy needs ${MIN_AIMED} clean ${clubName} shots to use your own pattern.`
}
