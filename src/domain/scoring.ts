import type { Course, Hole, HoleScore, Round } from './types'

export function roundHoles(round: Round, course: Course | undefined): Hole[] {
  if (!course) return []
  const holes = round.nineOrder.flatMap((n) => course.nines[n]?.holes ?? [])
  const card = round.card
  if (!card) return holes
  // The course's card has changed since: use the one this round was played on.
  return holes.map((h, i) => {
    const was = card.holes[i]
    if (!was) return h
    const out: Hole = { ...h, par: was.par }
    if (was.handicap !== undefined) out.handicap = was.handicap
    if (was.yards !== undefined) out.yards = { ...h.yards, [round.tee]: was.yards }
    return out
  })
}

export interface Totals {
  strokes: number
  par: number
  putts: number
  holesPlayed: number
  /** Par of only the holes with a score, so "to par" is fair mid-round. */
  parPlayed: number
  fairwaysHit: number
  fairwayChances: number
  greensInReg: number
  /** Holes with both strokes and putts entered, so GIR can be judged. */
  girChances: number
  penalties: number
}

export function totals(holes: Hole[], scores: HoleScore[], from = 0, to = holes.length): Totals {
  const t: Totals = {
    strokes: 0,
    par: 0,
    putts: 0,
    holesPlayed: 0,
    parPlayed: 0,
    fairwaysHit: 0,
    fairwayChances: 0,
    greensInReg: 0,
    girChances: 0,
    penalties: 0,
  }
  for (let i = from; i < to && i < holes.length; i++) {
    const hole = holes[i]
    const s = scores[i] ?? {}
    t.par += hole.par
    if (s.strokes) {
      t.strokes += s.strokes
      t.holesPlayed++
      t.parPlayed += hole.par
      if (s.green || (s.putts !== undefined && s.putts <= s.strokes)) {
        t.girChances++
        if (isGreenInRegulation(hole, s)) t.greensInReg++
      }
    }
    t.putts += s.putts ?? 0
    t.penalties += s.penalties ?? 0
    if (hole.par > 3 && s.fairway) {
      t.fairwayChances++
      if (s.fairway === 'hit') t.fairwaysHit++
    }
  }
  return t
}

/**
 * On the green in (par - 2) strokes or fewer. Your own Short / GIR / Long /
 * No Chance answer wins; otherwise it's worked out from strokes and putts.
 */
export function isGreenInRegulation(hole: Hole, s: HoleScore): boolean {
  if (s.green) return s.green === 'hit'
  if (!s.strokes || s.putts === undefined || s.putts > s.strokes) return false
  return s.strokes - s.putts <= hole.par - 2
}

/** Strokes and putts say the green was missed, so up and down applies. */
export function missedGreen(hole: Hole, s: HoleScore): boolean {
  if (s.green) return Boolean(s.strokes) && s.green !== 'hit'
  return Boolean(s.strokes && s.putts !== undefined && s.putts <= s.strokes && !isGreenInRegulation(hole, s))
}

/**
 * Up and down after a missed green: holed from off the green, or on and one
 * putt. A chip-in is yes and two or more putts no, whatever was saved; only a
 * one-putt needs the golfer's answer. Undefined when it doesn't apply or
 * wasn't answered.
 */
export function upDownResult(hole: Hole, s: HoleScore): boolean | undefined {
  if (!missedGreen(hole, s)) return undefined
  if (s.putts === 0) return true
  if ((s.putts ?? 0) >= 2) return false
  return s.upDown
}

export function toParLabel(strokes: number, par: number): string {
  const d = strokes - par
  if (d === 0) return 'E'
  return d > 0 ? `+${d}` : `${d}`
}

export type ScoreName = 'eagle' | 'birdie' | 'par' | 'bogey' | 'double' | 'triple'

export function scoreName(strokes: number, par: number): ScoreName {
  const d = strokes - par
  if (d <= -2) return 'eagle'
  if (d === -1) return 'birdie'
  if (d === 0) return 'par'
  if (d === 1) return 'bogey'
  if (d === 2) return 'double'
  return 'triple'
}

/**
 * "thru 7", "thru 7 · 1 missing", "Final" or "17 of 18 holes". "thru" counts
 * to the last hole scored, so a forgotten hole shows up rather than hiding.
 */
export function progressLabel(holes: Hole[], scores: HoleScore[], finished: boolean): string {
  let last = -1
  let played = 0
  for (let i = 0; i < holes.length; i++) {
    if (scores[i]?.strokes) {
      last = i
      played++
    }
  }
  if (finished) return played === holes.length ? 'Final' : `${played} of ${holes.length} holes`
  const missing = last + 1 - played
  return `thru ${last + 1}${missing ? ` · ${missing} missing` : ''}`
}

/**
 * Keeps the extra answers in step with the score and putts. After a missed
 * green, a chip-in (no putts) is an up and down and two or more putts isn't,
 * so only a one-putt needs asking.
 */
export function tidyScore(s: HoleScore, hole: Hole, prev: HoleScore): HoleScore {
  const out = { ...s }
  if (!out.putts) delete out.firstPutt
  if (!missedGreen(hole, out)) delete out.upDown
  else if (out.putts === 0) out.upDown = true
  else if ((out.putts ?? 0) >= 2) out.upDown = false
  else if (prev.putts !== 1 || !missedGreen(hole, prev)) delete out.upDown
  return out
}
