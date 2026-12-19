import { suggestClub } from '../domain/bag'
import { playsLike } from '../domain/playsLike'
import type { PlaysLike, Weather } from '../domain/playsLike'
import { roundHoles } from '../domain/scoring'
import type { Course, LngLat, Round } from '../domain/types'
import { bearingBetween, greenMiddle, yardsBetween } from '../geo/geo'
import type { AppData } from './data'
import type { GpsQuality } from './useLocation'

export function activeRound(d: AppData): { round: Round; course: Course } | undefined {
  const round = d.rounds.find((r) => r.id === d.activeRoundId && !r.finishedAt)
  const course = round && d.courses.find((c) => c.id === round.courseId)
  return round && course ? { round, course } : undefined
}

/** Everything the Hole and Caddy tabs show about the hole in play. */
export function holeView(round: Round, course: Course) {
  const holes = roundHoles(round, course)
  const idx = Math.min(round.current, holes.length - 1)
  const nineIdx = round.nineOrder[Math.floor(idx / 9)]
  return { holes, idx, hole: holes[idx], nineIdx, nine: course.nines[nineIdx] }
}

/** Live conditions for plays-like: weather, and ground height at each end of the shot. */
export interface Conditions {
  weather?: Weather
  fromFt?: number
  toFt?: number
}

/** Plays-like only matters for a real shot, not a putt or chip. */
export const PLAYS_LIKE_MIN_YARDS = 30

/**
 * The caddy's pick for the target, or else the middle of the green. The
 * club is picked for the plays-like distance when wind, height or
 * temperature are known; the straight distance is still shown.
 */
export function caddyAdvice(
  d: AppData,
  view: ReturnType<typeof holeView>,
  player: LngLat | undefined,
  quality: GpsQuality,
  target: LngLat | undefined,
  cond: Conditions = {},
) {
  const middle = greenMiddle(view.hole.green)
  const toMiddle = player && middle ? yardsBetween(player, middle) : undefined
  const farAway = toMiddle !== undefined && toMiddle > 700
  const onTee = Boolean(player && view.hole.tee && yardsBetween(player, view.hole.tee) < 30)
  const aim = target ?? middle
  const yards = player && target ? yardsBetween(player, target) : toMiddle
  const s = d.settings
  let pl: PlaysLike | undefined
  if (player && aim && yards !== undefined && yards >= PLAYS_LIKE_MIN_YARDS && !farAway) {
    pl = playsLike({
      yards,
      shotBearingDeg: bearingBetween(player, aim),
      weather: cond.weather,
      fromFt: cond.fromFt,
      toFt: cond.toFt,
      use: { wind: s.useWind, elevation: s.useElevation, temperature: s.useTemperature },
    })
    // Nothing to adjust for (all off, or nothing known yet): no plays-like.
    if (pl.wind === undefined && pl.elevation === undefined && pl.temperature === undefined) pl = undefined
  }
  const pickYards = pl ? pl.playsLike : yards
  const advice =
    quality === 'good' && !farAway && pickYards !== undefined
      ? suggestClub(d.bag, pickYards, { onTee: onTee && !target })
      : undefined
  return { advice, yards, playsLike: pl, toTarget: Boolean(target), farAway, onTee }
}

export interface NineChoice {
  /** Comma-separated nine indexes in playing order, e.g. "2,0". */
  v: string
  label: string
  group: 9 | 18
}

/** Every 18 (any two different nines, either order) and every single nine. */
export function nineChoices(names: string[]): NineChoice[] {
  const eighteens: NineChoice[] = []
  names.forEach((a, i) =>
    names.forEach((b, j) => {
      if (i !== j) eighteens.push({ v: `${i},${j}`, label: `${a} then ${b}`, group: 18 })
    }),
  )
  const nines: NineChoice[] = names.map((a, i) => ({ v: `${i}`, label: `${a} only`, group: 9 }))
  return [...eighteens, ...nines]
}
