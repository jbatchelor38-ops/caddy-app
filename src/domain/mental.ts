import type { HoleScore } from './types'

/**
 * The mental game: a short pre-shot routine, a breathing pattern to calm
 * down, and a "reset" after a bad hole. All rule-based and worked out on
 * the phone.
 */

export interface RoutineStep {
  /** A word or two, for the coach's big label. */
  cue: string
  /** What to do, in a sentence. */
  how: string
  /** About how long it takes, in seconds, for the coach's timer. */
  seconds: number
}

/**
 * The same short routine before every full shot. Kept under about 20
 * seconds from walking in, so it doesn't slow the group down. Steps match
 * what coaches teach: decide behind the ball, rehearse, commit, go.
 */
export const PRE_SHOT_ROUTINE: RoutineStep[] = [
  { cue: 'Pick a small target', how: 'Stand behind the ball and pick something small to aim at: a tree trunk, a bunker lip, a spot of color. Not just "the fairway".', seconds: 5 },
  { cue: 'Commit to the club', how: 'Decide the club and the shot. If you\u2019re between clubs, take the longer one and swing easy. No second-guessing once you walk in.', seconds: 4 },
  { cue: 'One rehearsal swing', how: 'One practice swing at the speed you want, feeling the finish. Not five.', seconds: 4 },
  { cue: 'Aim the face, then your feet', how: 'Walk in from the side, set the clubface at your target first, then square your feet and shoulders to it.', seconds: 5 },
  { cue: 'Breathe out and go', how: 'One look at the target, one slow breath out, and swing before your mind wanders.', seconds: 4 },
]

/** After the shot, good or bad. */
export const AFTER_SHOT = 'Give the shot 10 seconds, good or bad. Then it\u2019s done: put the club away and walk to the next one.'

export interface BreathPattern {
  inhale: number
  hold: number
  exhale: number
  breaths: number
}

/**
 * Breathe in for 4 and out for 6, three times: about 30 seconds. A longer
 * breath out than in is the part that calms the body down, and it fits
 * between shots without holding anyone up.
 */
export const CALM_BREATH: BreathPattern = { inhale: 4, hold: 0, exhale: 6, breaths: 3 }

/** Seconds for one breath. */
export const breathSeconds = (p: BreathPattern) => p.inhale + p.hold + p.exhale

/** Which part of the breath you're in, a number of seconds after starting. */
export function breathPhase(p: BreathPattern, t: number): { phase: 'in' | 'hold' | 'out' | 'done'; breath: number; left: number } {
  const one = breathSeconds(p)
  if (t >= one * p.breaths) return { phase: 'done', breath: p.breaths, left: 0 }
  const breath = Math.floor(t / one) + 1
  const s = t - (breath - 1) * one
  if (s < p.inhale) return { phase: 'in', breath, left: Math.ceil(p.inhale - s) }
  if (s < p.inhale + p.hold) return { phase: 'hold', breath, left: Math.ceil(p.inhale + p.hold - s) }
  return { phase: 'out', breath, left: Math.ceil(one - s) }
}

export type ResetReason = 'blowUp' | 'double' | 'penalty' | 'threePutt' | 'streak'

export interface ResetTip {
  reason: ResetReason
  /** A short heading, like "Reset". */
  title: string
  /** The tip itself, one or two short sentences. */
  text: string
  /** A small goal for the next hole. */
  goal: string
}

/**
 * Strokes over par that count as a bad hole. A 25 handicap gets about a
 * stroke a hole, so a double bogey is close to a normal hole: the reset
 * comes at a triple. Better players get it at a double.
 */
export function badHoleOver(level: number | undefined): number {
  return level !== undefined && level >= 18 ? 3 : 2
}

function isBad(s: HoleScore | undefined, par: number, over: number): boolean {
  if (!s || s.strokes === undefined) return false
  return s.strokes - par >= over || (s.penalties ?? 0) > 0 || (s.putts ?? 0) >= 3
}

/**
 * A reset tip after a bad hole, or nothing when the last hole was fine.
 * `prev` is the hole just finished; `before` the one before it, so two in a
 * row get a stronger reset. Picks the thing that went wrong: a penalty,
 * then a three-putt, then just the big number.
 */
export function resetTip(
  prev: { score: HoleScore | undefined; par: number },
  before: { score: HoleScore | undefined; par: number } | undefined,
  level: number | undefined,
): ResetTip | undefined {
  const over = badHoleOver(level)
  const s = prev.score
  if (!s || s.strokes === undefined || !isBad(s, prev.par, over)) return undefined
  const toPar = s.strokes - prev.par
  const big = toPar >= over
  const bogeyGoal = 'Next hole: bogey or better, from the safe side.'
  if (before && isBad(before.score, before.par, over)) {
    return {
      reason: 'streak',
      title: 'Slow it down',
      text: 'Two tough holes in a row. Walk a little slower to the next tee, take three slow breaths, and play one club safer off the tee.',
      goal: bogeyGoal,
    }
  }
  if ((s.penalties ?? 0) > 0) {
    return {
      reason: 'penalty',
      title: 'Let it go',
      text: 'That penalty is paid and gone. On the next tee, aim at the widest part of the hole and take the club that keeps you in play, even if it\u2019s shorter.',
      goal: bogeyGoal,
    }
  }
  if ((s.putts ?? 0) >= 3 && !big) {
    return {
      reason: 'threePutt',
      title: 'Reset your putting',
      text: 'Three putts happen. On the next green, think only about speed on the first putt: roll it into an imaginary 3-foot circle round the hole.',
      goal: 'Next green: two putts, first one for speed.',
    }
  }
  if ((s.putts ?? 0) >= 3) {
    return {
      reason: 'threePutt',
      title: 'Reset',
      text: 'Big number with three putts on top. Forget the score: on the next green, the first putt is only about speed, into a 3-foot circle.',
      goal: bogeyGoal,
    }
  }
  return toPar >= over + 1
    ? {
        reason: 'blowUp',
        title: 'Reset',
        text: 'One big number doesn\u2019t make the round. Most golfers at your level have one or two a round. Breathe, pick a small target, and take your trouble out of play on the next tee.',
        goal: bogeyGoal,
      }
    : {
        reason: 'double',
        title: 'Reset',
        text: 'That one\u2019s done. Don\u2019t try to win the strokes back on the next hole: that\u2019s how one bad hole becomes two. Play to the fat part of the fairway and the middle of the green.',
        goal: bogeyGoal,
      }
}
