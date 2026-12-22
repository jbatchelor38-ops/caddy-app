import type { FairwayResult, Hole, HoleScore, LngLat, Shot } from './types'
import { trueMiddle, yardsBetween } from '../geo/geo'
import { alongAcross } from './strategy'

/** A position worse than this, in yards, isn't sure enough to count shots by. */
const SURE_YARDS = 20
const TEE_YARDS = 30
/** Each shot has to start about where the last one stopped, or one is missing. */
const GAP_YARDS = 15

export interface ScoreHint {
  /** Tracked shots from the tee to the green. */
  shots: number
  /** What that makes with your putts and penalties. Missing until you enter putts. */
  strokes?: number
  fairway?: FairwayResult
}

/**
 * What your tracked shots say you made, only when they cover the hole from
 * the tee to the green with none missing. Never saved until you confirm it.
 */
export function scoreHint(hole: Hole, score: HoleScore, tracked: Shot[]): ScoreHint | undefined {
  const shots = [...tracked].sort((a, b) => a.at - b.at)
  const middle = trueMiddle(hole.green)
  if (!shots.length || !hole.tee || !middle) return undefined
  if (yardsBetween(hole.tee, shots[0].from) > TEE_YARDS) return undefined
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i]
    if (!s.to || Math.max(s.fromError ?? 0, s.toError ?? 0) > SURE_YARDS) return undefined
    if (i && yardsBetween(shots[i - 1].to!, s.from) > GAP_YARDS) return undefined
  }
  // Chips near the green aren't tracked, so it has to have stopped on the green itself.
  const half = Math.min(...[hole.green.front, hole.green.back].map((e) => (e ? yardsBetween(middle, e) : 12)))
  if (yardsBetween(middle, shots.at(-1)!.to!) > Math.max(half, 8) + 2) return undefined
  const hint: ScoreHint = { shots: shots.length }
  if (score.putts !== undefined) hint.strokes = shots.length + score.putts + (score.penalties ?? 0)
  const fairway = hole.par > 3 && !score.fairway && shots[1] ? teeResult(hole, hole.tee, shots[1]) : undefined
  if (fairway) hint.fairway = fairway
  return hint
}

/** Only from a lie you picked for the second shot: where the fairway's edges are isn't mapped. */
function teeResult(hole: Hole, tee: LngLat, second: Shot): FairwayResult | undefined {
  if (second.lie === 'fairway') return 'hit'
  if (!second.lie || second.lie === 'tee' || !hole.fairway) return undefined
  const { across } = alongAcross(tee, hole.fairway, second.from)
  return Math.abs(across) < 8 ? undefined : across > 0 ? 'right' : 'left'
}

/** You look to be standing on the next tee, and this hole is behind you. */
export function atNextTee(player: LngLat | undefined, hole: Hole, next: Hole | undefined): boolean {
  if (!player || !next?.tee) return false
  const away = yardsBetween(player, next.tee)
  if (away > 20) return false
  if (hole.tee && yardsBetween(player, hole.tee) <= away + 15) return false
  const green = trueMiddle(hole.green)
  return !green || yardsBetween(player, green) > away + 10
}
