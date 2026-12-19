import { suggestClub } from './bag'
import { hazardsInPlay, HAZARD_NAMES, planShot } from './strategy'
import { strokesPerHole as courseStrokesPerHole } from './handicap'
import type { ShotPlan } from './strategy'
import type { Club, Hole } from './types'
import { greenMiddle, yardsBetween } from '../geo/geo'

/**
 * The plan for a round before you tee off: for each hole, the club off the
 * tee, where the trouble is, and how hard to push. Built from your mapped
 * holes and hazards, your bag, your handicap and how you've scored there.
 */

export type HoleMode = 'attack' | 'steady' | 'safe'

export interface HolePlan {
  /** 0-based position in the round. */
  index: number
  hole: Hole
  nineName: string
  /** Scorecard yards from your tees, else the mapped tee-to-green distance. */
  yards?: number
  /** Strokes your handicap gives you here. */
  strokes: number
  /** Par plus your strokes: a good score on this hole for you. */
  yourPar: number
  mode: HoleMode
  /** The club off the tee (or into a par 3), and why. */
  club?: Club
  /** Plain-words notes, most important first. */
  notes: string[]
  mapped: boolean
  /** Your average score here in past rounds, when you've played it twice or more. */
  average?: number
}

export interface GamePlan {
  holes: HolePlan[]
  par: number
  /** Par plus your handicap strokes. */
  target: number
  handicap?: number
}

export interface PlanRoundInput {
  holes: { hole: Hole; nineName: string }[]
  tee: string
  bag: Club[]
  /** Your handicap index. */
  handicap?: number
  /** Course Handicap for these holes and tees, from the ratings, when known: it beats working from the index. */
  courseStrokes?: number
  /** Your scores on each of these holes in past rounds, same order. */
  history?: number[][]
  fmt?: (yards: number) => string
}

/** How many strokes a handicap gives on each hole, hardest first (by the card's handicap index). */
export function strokesPerHole(holes: Hole[], handicap: number | undefined): number[] {
  if (!handicap || handicap <= 0) return holes.map(() => 0)
  const n = holes.length
  // A 9-hole round gets half the 18-hole handicap.
  const total = Math.round(n >= 18 ? handicap : (handicap * n) / 18)
  const order = holes
    .map((h, i) => ({ i, hcp: h.handicap ?? 99 }))
    .sort((a, b) => a.hcp - b.hcp || a.i - b.i)
  const rank = new Array<number>(n)
  order.forEach((o, r) => (rank[o.i] = r))
  return holes.map((_, i) => Math.floor(total / n) + (rank[i] < total % n ? 1 : 0))
}

/** The latest handicap the app knows: from your imported rounds, newest first. */
export function knownHandicap(history: { at: number; handicap?: number }[]): number | undefined {
  return history.filter((h) => h.handicap !== undefined).sort((a, b) => b.at - a.at)[0]?.handicap
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

export function planRound(p: PlanRoundInput): GamePlan {
  const fmt = p.fmt ?? ((y: number) => `${Math.round(y)} yd`)
  const holes = p.holes.map((x) => x.hole)
  const strokes = p.courseStrokes !== undefined ? courseStrokesPerHole(holes, p.courseStrokes) : strokesPerHole(holes, p.handicap)
  const n = holes.length
  const hardRank = holes
    .map((h, i) => ({ i, hcp: h.handicap ?? 99 }))
    .sort((a, b) => a.hcp - b.hcp)
    .map((o) => o.i)
  const clubs = p.bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => b.carry - a.carry)
  const driver = clubs[0]

  const plans = p.holes.map(({ hole, nineName }, index): HolePlan => {
    const middle = greenMiddle(hole.green)
    const mapped = Boolean(hole.tee && middle)
    const yards = hole.yards?.[p.tee] ?? (hole.tee && middle ? Math.round(yardsBetween(hole.tee, middle)) : undefined)
    const s = strokes[index]
    const past = p.history?.[index]?.filter((x) => x > 0) ?? []
    const plan: HolePlan = { index, hole, nineName, yards, strokes: s, yourPar: hole.par + s, mode: 'steady', notes: [], mapped }
    if (past.length >= 2) plan.average = Math.round(mean(past) * 10) / 10
    const hard = hardRank.indexOf(index) < Math.ceil(n / 3)

    let danger: string | undefined
    if (hole.tee && middle && driver) {
      const hazards = hazardsInPlay(hole.hazards, hole.tee, middle)
      const big = hazards.find((r) => r.hazard.kind === 'water' || r.hazard.kind === 'ob')
      if (big) danger = `${HAZARD_NAMES[big.hazard.kind].toLowerCase()} ${big.side === 'across' ? 'to carry' : `on the ${big.side}`}`
      let shot: ShotPlan | undefined
      if (hole.par === 3) {
        const pick = suggestClub(p.bag, yards ?? yardsBetween(hole.tee, middle))
        plan.club = pick?.club
        if (pick?.club) shot = planShot({ from: hole.tee, green: middle, club: pick.club, approach: true, hazards, bag: p.bag, fmt })
      } else {
        const fw = hole.fairway
        const fairway = fw ? { at: fw, hazards: hazardsInPlay(hole.hazards, hole.tee, fw, yardsBetween(hole.tee, fw) + 60) } : undefined
        shot = planShot({ from: hole.tee, green: middle, club: driver, approach: false, hazards, fairway, bag: p.bag, fmt })
        plan.club = shot.warning && shot.safer ? shot.safer : driver
      }
      if (shot?.warning) plan.notes.push(shot.warning)
      if (shot && Math.abs(shot.shift) >= 3) {
        const side = shot.shift > 0 ? 'right' : 'left'
        plan.notes.push(
          `${hole.par === 3 ? 'Aim at the' : 'Favor the'} ${side} side${shot.reasons.length ? `: ${shot.reasons.join(', ')}` : ''}.`,
        )
      } else if (shot?.reasons.includes('trouble on both sides of the green') || shot?.reasons.includes('trouble on both sides where it lands')) {
        plan.notes.push('Trouble on both sides: aim for the middle.')
      }
    } else {
      plan.notes.push('Not mapped yet. Map the tee and green to get a club and an aim spot.')
    }

    // How hard to push.
    if (danger) {
      plan.mode = 'safe'
      plan.notes.unshift(`Play safe: ${danger}. ${plan.yourPar > hole.par ? `Your par here is ${plan.yourPar}.` : 'Take the trouble out of play.'}`)
    } else if (hard && s > 0) {
      plan.mode = 'steady'
      plan.notes.unshift(`One of the hardest holes. ${plan.yourPar} is a good score: no hero shots.`)
    } else if (!hole.hazards?.length && mapped) {
      plan.mode = 'attack'
      plan.notes.unshift(hole.par === 5 ? 'No trouble mapped: a chance to score.' : 'No trouble mapped: swing freely.')
    } else if (hole.par === 5 && mapped) {
      plan.mode = 'attack'
      plan.notes.unshift('No water or out of bounds: a scoring chance.')
    }
    if (plan.average !== undefined) {
      const diff = plan.average - hole.par
      plan.notes.push(`You average ${plan.average} here (${diff > 0 ? '+' : ''}${Math.round(diff * 10) / 10}).`)
    }
    return plan
  })

  const par = holes.reduce((a, h) => a + h.par, 0)
  return { holes: plans, par, target: par + strokes.reduce((a, b) => a + b, 0), handicap: p.handicap }
}
