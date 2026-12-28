import { strokesPerHole } from './handicap'
import type { Hole, HoleScore, RoundGoal } from './types'

/** What to call a goal: "Break 90", "Beat Your Best (84)", "Play to Your Handicap". */
export function goalName(g: RoundGoal): string {
  if (g.kind === 'break') return `Break ${g.target + 1}`
  if (g.kind === 'best') return `Beat Your Best (${g.target + 1})`
  if (g.kind === 'handicap') return `Play to Your Handicap (${g.target})`
  return `Shoot ${g.target}`
}

export interface GoalChoice {
  key: string
  goal: RoundGoal
}

/** The goals that make sense for this many holes. Personal best and handicap only when they're known. */
export function goalChoices(holes: number, best?: number, handicapTarget?: number): GoalChoice[] {
  const breaks = holes > 9 ? [100, 90, 80] : [50, 45, 40]
  const goals: RoundGoal[] = breaks.map((n) => ({ kind: 'break', target: n - 1 }))
  if (best) goals.push({ kind: 'best', target: best - 1 })
  if (handicapTarget) goals.push({ kind: 'handicap', target: handicapTarget })
  return goals.map((goal) => ({ key: goalKey(goal), goal }))
}

/** Fewer full rounds than this can't say what's realistic. */
export const MIN_FOR_SUGGESTION = 3
const SUGGEST_FROM = 10

/**
 * A goal a little better than you usually shoot: the next 5 under your
 * average over your last ten full rounds. Nothing without enough rounds.
 * `scores` runs oldest to newest.
 */
export function suggestGoal(scores: number[]): { goal: RoundGoal; average: number; rounds: number } | undefined {
  const last = scores.slice(-SUGGEST_FROM)
  if (last.length < MIN_FOR_SUGGESTION) return undefined
  const average = last.reduce((a, v) => a + v, 0) / last.length
  return { goal: { kind: 'break', target: (Math.ceil(average / 5) - 1) * 5 - 1 }, average: Math.round(average), rounds: last.length }
}

export const goalKey = (g: RoundGoal | undefined) => (g ? `${g.kind}:${g.target}` : '')

export interface GoalProgress {
  target: number
  strokes: number
  scored: number
  holesLeft: number
  /** Strokes you can still take on the holes left. Negative when it's gone. */
  left: number
  parLeft: number
  /**
   * Strokes in hand (+) or over (−) against an even pace: the goal's strokes
   * over par spread over the holes, the hardest getting them first.
   */
  spare: number
  state: 'made' | 'missed' | 'ahead' | 'on' | 'behind' | 'gone'
}

/** Two under par on every hole left is past any realistic day. */
const BEST_PER_HOLE = 2

export function goalProgress(goal: RoundGoal, holes: Hole[], scores: HoleScore[]): GoalProgress | undefined {
  if (!holes.length) return undefined
  const par = holes.reduce((a, h) => a + h.par, 0)
  const over = goal.target - par
  // Under par, the strokes to gain come off the easiest holes, more than one each if it takes it.
  const extra = over >= -holes.length ? strokesPerHole(holes, over) : holes.map(() => over / holes.length)
  let strokes = 0
  let scored = 0
  let pace = 0
  let parLeft = 0
  holes.forEach((h, i) => {
    const s = scores[i]?.strokes
    if (s) {
      strokes += s
      scored++
      pace += h.par + extra[i]
    } else parLeft += h.par
  })
  const holesLeft = holes.length - scored
  const left = goal.target - strokes
  const spare = Math.round(pace - strokes)
  const state =
    holesLeft === 0 ? (left >= 0 ? 'made' : 'missed')
    : left < parLeft - holesLeft * BEST_PER_HOLE || left < holesLeft ? 'gone'
    : spare > 0 ? 'ahead'
    : spare < 0 ? 'behind'
    : 'on'
  return { target: goal.target, strokes, scored, holesLeft, left, parLeft, spare, state }
}

const n = (v: number, one: string) => `${v} ${one}${v === 1 ? '' : 's'}`

/** "2 strokes in hand. 43 or better on the last 8 holes makes it." */
export function goalLine(p: GoalProgress): string {
  if (p.state === 'made') return `You did it: ${p.strokes}.`
  if (p.state === 'missed') return `You shot ${p.strokes}, ${n(-p.left, 'stroke')} over.`
  if (!p.scored) return `${p.target} or better, par is ${p.parLeft}. That's ${p.target >= p.parLeft ? `${n(p.target - p.parLeft, 'stroke')} over par to use` : `${n(p.parLeft - p.target, 'stroke')} under par`}.`
  if (p.state === 'gone') return "It's out of reach today. Play each hole for its own sake."
  const pace = p.state === 'ahead' ? `${n(p.spare, 'stroke')} in hand` : p.state === 'behind' ? `${n(-p.spare, 'stroke')} behind the pace` : 'Right on pace'
  return `${pace}. ${p.left} or better on the ${p.holesLeft === 1 ? 'last hole' : `last ${p.holesLeft} holes`} makes it.`
}

/** How the goal should shape the next shot. Never a push to take on more risk. */
export function goalAdvice(p: GoalProgress): string | undefined {
  if (!p.scored || p.state === 'made' || p.state === 'missed' || p.state === 'gone') return undefined
  if (p.state === 'ahead') return "You don't need a hero shot. The safe play protects it."
  if (p.state === 'behind') return 'Chasing it back in one swing is how doubles happen. Take the recommended play and give yourself chances.'
  return 'Keep doing this: penalties and doubles are what would cost you.'
}
