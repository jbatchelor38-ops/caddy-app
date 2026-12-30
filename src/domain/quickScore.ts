import type { FairwayResult, Hole, HoleScore, LngLat, Shot } from './types'
import { trueMiddle, yardsBetween } from '../geo/geo'
import { onGreen } from './green'
import { tidyScore } from './scoring'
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
  // Off the green there's a chip still to count.
  if (!onGreen(hole.green, shots.at(-1)!.to!)) return undefined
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

/** What's left to ask about a hole: your score, then your putts. Nothing once both are in. */
export type QuickAsk = 'score' | 'putts'

export function quickAsk(score: HoleScore, hint?: ScoreHint): QuickAsk | undefined {
  if (score.putts !== undefined) return score.strokes === undefined && hint?.strokes === undefined ? 'score' : undefined
  // Every shot to the green was tracked, so the putts are all that's missing.
  return score.strokes === undefined && !hint ? 'score' : 'putts'
}

export interface QuickPick {
  value: number
  /** Your score for the hole if you tap it. */
  strokes: number
}

/** One tap each: a birdie to a triple, or no putts to four. Only the ones that can be true. */
export function quickPicks(hole: Hole, score: HoleScore, hint?: ScoreHint): QuickPick[] {
  if (quickAsk(score, hint) === 'score')
    return [-1, 0, 1, 2, 3].map((d) => hole.par + d).filter((v) => score.putts === undefined || v > score.putts).map((v) => ({ value: v, strokes: v }))
  return [0, 1, 2, 3, 4]
    .map((v) => ({ value: v, strokes: score.strokes ?? (hint?.shots ?? 0) + v + (score.penalties ?? 0) }))
    .filter((p) => score.strokes === undefined || p.value < score.strokes)
}

/** The hole's score after a tap, with what the tracked shots say about the drive. */
export function quickTap(hole: Hole, score: HoleScore, pick: QuickPick, hint?: ScoreHint): HoleScore {
  const next: HoleScore = { ...score, strokes: pick.strokes }
  if (quickAsk(score, hint) === 'putts') {
    next.putts = pick.value
    if (hint?.fairway && !score.fairway) next.fairway = hint.fairway
  }
  return tidyScore(next, hole, score)
}

/**
 * Holes (from 0) you played past without a score. The holes after your last
 * score count only when it's the last two: stopping after nine isn't forgetting.
 */
export function blankHoles(scores: HoleScore[], holes: number): number[] {
  const done = (i: number) => scores[i]?.strokes !== undefined
  let last = holes - 1
  while (last >= 0 && !done(last)) last--
  if (last < 0) return []
  const end = holes - 1 - last <= 2 ? holes : last
  return Array.from({ length: end }, (_, i) => i).filter((i) => !done(i))
}

/** How close to the next tee counts: on the box, or in the cart beside it once this hole is done. */
const NEXT_TEE_YARDS = 20
const NEXT_TEE_CART_YARDS = 45

/** Right on the box, since this can point anywhere in the round. */
const OTHER_TEE_YARDS = 15

/**
 * You're standing on the tee of another hole of the round (from 0): the
 * app was left behind, or you started on a different hole. The nearest one
 * without a score, and never when this hole's own tee is just as close.
 */
export function otherTee(player: LngLat | undefined, holes: Hole[], idx: number, scores: HoleScore[]): number | undefined {
  if (!player) return undefined
  const away = (i: number) => (holes[i]?.tee ? yardsBetween(player, holes[i].tee!) : Infinity)
  let best: number | undefined
  holes.forEach((_h, i) => {
    if (i === idx || scores[i]?.strokes !== undefined || away(i) > OTHER_TEE_YARDS) return
    if (best === undefined || away(i) < away(best)) best = i
  })
  return best !== undefined && away(idx) > away(best) + 15 ? best : undefined
}

/** You look to be standing on the next tee, and this hole is behind you. `done`: nothing is left to play here. */
export function atNextTee(player: LngLat | undefined, hole: Hole, next: Hole | undefined, done = false): boolean {
  if (!player || !next?.tee) return false
  const away = yardsBetween(player, next.tee)
  if (away > (done ? NEXT_TEE_CART_YARDS : NEXT_TEE_YARDS)) return false
  if (hole.tee && yardsBetween(player, hole.tee) <= away + 15) return false
  const green = trueMiddle(hole.green)
  return !green || yardsBetween(player, green) > away + 10
}
