import { suggestClub } from './bag'
import { hazardsInPlay, HAZARD_NAMES, isPenalty, layupClub, planShot, rollYards } from './strategy'
import { strokesPerHole as courseStrokesPerHole } from './handicap'
import type { ShotPlan } from './strategy'
import type { Club, Hazard, Hole } from './types'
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
  rounds?: number
  /** On a par 3 between clubs: the other one. */
  clubOr?: Club
}

export interface GamePlan {
  holes: HolePlan[]
  par: number
  /** Par plus your handicap strokes: net par, a good day. */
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
  /** The side you miss off the tee, when there's a clear one. */
  teeMiss?: 'left' | 'right'
  /** Your usual miss with a club, yards right (+) or left (−), when it's a real pattern. */
  clubMiss?: (c: Club) => number | undefined
  /** The distance you like to have left into a green. */
  prefer?: number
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

/**
 * Before the app has worked out your index, the newest 18Birdies figure
 * stands in: only from full 18-hole rounds, as the handicap tracking uses.
 */
export function knownHandicap(history: { at: number; handicap?: number; holeStrokes?: (number | null)[] }[]): number | undefined {
  return history
    .filter((h) => h.handicap !== undefined && (!h.holeStrokes || (h.holeStrokes.length === 18 && h.holeStrokes.every((x) => x !== null && x > 0))))
    .sort((a, b) => b.at - a.at)[0]?.handicap
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

/** Driver finishing closer than this leaves an awkward half shot. */
export const HALF_WEDGE_YARDS = 70

export function planRound(p: PlanRoundInput): GamePlan {
  const fmt = p.fmt ?? ((y: number) => `${Math.round(y)} yd`)
  const holes = p.holes.map((x) => x.hole)
  const strokes = p.courseStrokes !== undefined ? courseStrokesPerHole(holes, p.courseStrokes) : strokesPerHole(holes, p.handicap)
  const n = holes.length
  // Only holes with a stroke index on the card can be called hard.
  const hardRank = holes
    .map((h, i) => ({ i, hcp: h.handicap }))
    .filter((o): o is { i: number; hcp: number } => o.hcp !== undefined)
    .sort((a, b) => a.hcp - b.hcp)
    .map((o) => o.i)
  const clubs = p.bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => b.carry - a.carry)
  const driver = clubs[0]
  const finish = (c: Club) => c.carry + rollYards(c)

  const plans = p.holes.map(({ hole, nineName }, index): HolePlan => {
    const middle = greenMiddle(hole.green)
    const mapped = Boolean(hole.tee && middle)
    // The mapped tee when there is one, so the club and the hazards are measured from the same spot.
    const yards = hole.tee && middle ? Math.round(yardsBetween(hole.tee, middle)) : hole.yards?.[p.tee]
    const s = strokes[index]
    const past = p.history?.[index]?.filter((x) => x > 0) ?? []
    const plan: HolePlan = { index, hole, nineName, yards, strokes: s, yourPar: hole.par + s, mode: 'steady', notes: [], mapped }
    if (past.length >= 2) {
      plan.average = Math.round(mean(past) * 10) / 10
      plan.rounds = past.length
    }
    const hard = hardRank.indexOf(index) >= 0 && hardRank.indexOf(index) < Math.ceil(n / 3)

    if (!hole.tee || !middle) {
      plan.notes.push('Not mapped yet. Map the tee and green to get a club and an aim spot.')
      return finishPlan(plan, hard, undefined, false)
    }
    if (!driver) {
      plan.notes.push('Add your clubs on the Game tab to get a club for each hole.')
      return finishPlan(plan, hard, undefined, Boolean(hole.hazards?.length))
    }
    const tee = hole.tee
    const hazards = hazardsInPlay(hole.hazards, tee, middle)
    const fw = hole.fairway
    const fairway = fw ? { at: fw, hazards: hazardsInPlay(hole.hazards, tee, fw, yardsBetween(tee, fw) + 60) } : undefined
    // Water or OB that can catch this shot, in plain words.
    let danger: string | undefined
    const toGreen = yardsBetween(tee, middle)

    if (hole.par === 3) {
      const pick = suggestClub(p.bag, toGreen, { onTee: true })
      let club = pick?.club
      if (club) {
        let shot = planShot({ from: tee, green: middle, club, approach: true, hazards, bag: p.bag, prefer: p.prefer, clubMiss: p.clubMiss?.(club), fmt })
        // Trouble in front: the club line says the club that carries it.
        if (shot.warning && shot.more) {
          club = shot.more
          shot = { ...planShot({ from: tee, green: middle, club, approach: true, hazards, bag: p.bag, prefer: p.prefer, clubMiss: p.clubMiss?.(club), fmt }), warning: shot.warning }
        }
        plan.club = club
        if (pick?.kind === 'between' && pick.alternative && club === pick.club) plan.clubOr = pick.alternative
        if (shot.warning) plan.notes.push(shot.warning)
        aimNote(plan, shot, 'Aim')
        const wet = hazards.find((r) => isPenalty(r.hazard.kind) && (r.side === 'across' ? r.nearAlong < toGreen && r.farAlong > toGreen - 40 : r.farAlong >= toGreen - 30))
        if (wet) danger = `${lower(wet.hazard.kind)} ${wet.side === 'across' ? 'in front of the green' : `${wet.side} of the green`}`
      }
    } else {
      let club = driver
      let shot = planShot({ from: tee, green: middle, club, approach: false, hazards, fairway, bag: p.bag, prefer: p.prefer, teeMiss: p.teeMiss, fmt })
      const reads = fairway?.hazards ?? hazards
      // Water or OB across where the drive lands: take the club that stays short, and plan it again.
      if (shot.warning && shot.safer) {
        const warned = shot.warning
        club = shot.safer
        shot = { ...planShot({ from: tee, green: middle, club, approach: false, hazards, fairway, bag: p.bag, prefer: p.prefer, teeMiss: p.teeMiss, fmt }), warning: warned }
        const across = reads.find((r) => r.side === 'across' && isPenalty(r.hazard.kind))
        if (across) danger = `${lower(across.hazard.kind)} crosses at about ${fmt(across.reach)}`
      } else if (toGreen - finish(driver) < HALF_WEDGE_YARDS && toGreen > 150) {
        // A short par 4: Driver leaves a half wedge (or flies the green). Leave a full swing instead.
        const lay = layupClub(p.bag, driver, toGreen - HALF_WEDGE_YARDS, toGreen, p.prefer)
        if (lay) {
          club = lay
          shot = planShot({ from: tee, green: middle, club, approach: false, hazards, fairway, bag: p.bag, prefer: p.prefer, teeMiss: p.teeMiss, fmt })
          plan.notes.push(`Driver leaves an awkward half shot. Your ${lay.name} leaves about ${fmt(toGreen - finish(lay))} for a full swing.`)
        }
      }
      plan.club = club
      if (shot.warning) plan.notes.push(shot.warning)
      aimNote(plan, shot, 'Favor the')
      // Water or OB beside where it lands.
      const land = shot.yards
      const beside = reads.find(
        (r) => r.side !== 'across' && isPenalty(r.hazard.kind) && r.nearAlong <= land + 20 && r.farAlong >= land - 30 && Math.abs(r.offLine) <= (r.hazard.kind === 'ob' ? 45 : 35),
      )
      if (!danger && beside) danger = `${lower(beside.hazard.kind)} ${beside.side} where your ${club.name} lands`

      // The next shot, from where this one finishes.
      const from = shot.at
      const left = yardsBetween(from, middle)
      const next = hazardsInPlay(hole.hazards, from, middle)
      const reachable = clubs.filter((c) => c !== driver).some((c) => c.carry >= left - 10)
      if (reachable) {
        const pick = suggestClub(p.bag, left)
        if (pick?.club && pick.kind !== 'putt' && pick.kind !== 'pitch') {
          const app = planShot({ from, green: middle, club: pick.club, approach: true, hazards: next, bag: p.bag, prefer: p.prefer, clubMiss: p.clubMiss?.(pick.club), fmt })
          if (app.warning) plan.notes.push(`Next shot: ${app.warning}`)
          else if (Math.abs(app.shift) >= 3) plan.notes.push(`Into the green: aim ${app.shift > 0 ? 'right' : 'left'} of the middle: ${app.reasons.join(', ')}.`)
        }
      } else if (hole.par === 5) {
        // A par 5 in three: lay up to a full wedge.
        const lay = layupClub(p.bag, driver, left - 30, left, p.prefer)
        if (lay) plan.notes.push(`Three easy shots: then your ${lay.name}, leaving about ${fmt(left - finish(lay))} for a full swing.`)
      }
    }
    return finishPlan(plan, hard, danger, Boolean(hole.hazards?.length))
  })

  const par = holes.reduce((a, h) => a + h.par, 0)
  return { holes: plans, par, target: par + strokes.reduce((a, b) => a + b, 0), handicap: p.handicap }
}

const lower = (k: Hazard['kind']) => HAZARD_NAMES[k].toLowerCase()

function aimNote(plan: HolePlan, shot: ShotPlan, verb: 'Aim' | 'Favor the') {
  if (Math.abs(shot.shift) >= 3) {
    const side = shot.shift > 0 ? 'right' : 'left'
    plan.notes.push(`${verb === 'Aim' ? 'Aim at the' : 'Favor the'} ${side} side${shot.reasons.length ? `: ${shot.reasons.join(', ')}` : ''}.`)
  } else if (shot.reasons.some((r) => r.startsWith('trouble on both sides'))) {
    plan.notes.push('Trouble on both sides: aim for the middle.')
  }
}

/** How hard to push, and how you've scored here. */
function finishPlan(plan: HolePlan, hard: boolean, danger: string | undefined, hazardsMapped: boolean): HolePlan {
  const { hole, yourPar, strokes } = plan
  const over = plan.average !== undefined ? plan.average - yourPar : undefined
  if (danger) {
    plan.mode = 'safe'
    plan.notes.unshift(`Play safe: ${danger}. ${yourPar > hole.par ? `${yourPar} is your par here.` : 'Take the trouble out of play.'}`)
  } else if (hard && strokes > 0) {
    plan.notes.unshift(`One of the hardest holes. ${yourPar} is a good score: no hero shots.`)
  } else if (!plan.mapped) {
    // Steady, with the not-mapped note.
  } else if (!hazardsMapped) {
    plan.notes.unshift('No hazards mapped yet, so the caddy can\u2019t tell where the trouble is. Map them to get a call here.')
  } else if (over !== undefined && over >= 1) {
    plan.notes.unshift('No water or out of bounds in play, but this hole has been costing you: play to your par.')
  } else {
    plan.mode = 'attack'
    plan.notes.unshift(`No water or out of bounds in play: a good chance at ${yourPar > hole.par ? `your par of ${yourPar}` : 'par'}.`)
  }
  if (plan.average !== undefined && over !== undefined) {
    const rounds = (plan.rounds ?? 0) > 0 ? ` (${plan.rounds} rounds)` : ''
    const vs = Math.abs(over) < 0.25 ? `right on your par of ${yourPar}` : `${Math.abs(Math.round(over * 10) / 10)} ${over > 0 ? 'over' : 'under'} your par of ${yourPar}`
    plan.notes.push(`You average ${plan.average} here${rounds}, ${vs}.`)
  }
  return plan
}
