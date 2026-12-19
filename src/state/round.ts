import { suggestClub } from '../domain/bag'
import { roundHoles } from '../domain/scoring'
import type { Course, LngLat, Round } from '../domain/types'
import { greenMiddle, yardsBetween } from '../geo/geo'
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

/** The caddy's pick for the target, or else the middle of the green. */
export function caddyAdvice(
  d: AppData,
  view: ReturnType<typeof holeView>,
  player: LngLat | undefined,
  quality: GpsQuality,
  target: LngLat | undefined,
) {
  const middle = greenMiddle(view.hole.green)
  const toMiddle = player && middle ? yardsBetween(player, middle) : undefined
  const farAway = toMiddle !== undefined && toMiddle > 700
  const onTee = Boolean(player && view.hole.tee && yardsBetween(player, view.hole.tee) < 30)
  const yards = player && target ? yardsBetween(player, target) : toMiddle
  const advice =
    quality === 'good' && !farAway && yards !== undefined
      ? suggestClub(d.bag, yards, { onTee: onTee && !target })
      : undefined
  return { advice, yards, toTarget: Boolean(target), farAway, onTee }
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
