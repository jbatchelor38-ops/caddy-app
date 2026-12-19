import { bearingBetween, offset, yardsBetween, METERS_PER_YARD } from '../geo/geo'
import type { Club, Hazard, HazardKind, LngLat } from './types'

/**
 * The caddy's game plan for one shot: where the trouble is, how far it is
 * to reach and to clear it, and where to aim. Everything is measured along
 * the straight line from where you are to the green.
 */

export const HAZARD_NAMES: Record<HazardKind, string> = {
  water: 'Water',
  bunker: 'Bunker',
  trees: 'Trees',
  ob: 'Out of bounds',
}

/** Where a spot sits: yards along the line of play, and yards right (+) or left (−) of it. */
export function alongAcross(from: LngLat, toward: LngLat, p: LngLat): { along: number; across: number } {
  const d = yardsBetween(from, p)
  if (d === 0) return { along: 0, across: 0 }
  const angle = ((bearingBetween(from, p) - bearingBetween(from, toward)) * Math.PI) / 180
  return { along: d * Math.cos(angle), across: d * Math.sin(angle) }
}

export type HazardSide = 'left' | 'right' | 'across'

export interface HazardRead {
  hazard: Hazard
  side: HazardSide
  /** Straight-line yards to the nearer end and to the farther end. */
  reach: number
  clear: number
  /** The same two, as they play today (wind and temperature), when known. */
  reachPlays?: number
  clearPlays?: number
  /** Yards along the line of play to the near and far ends. */
  nearAlong: number
  farAlong: number
  /** Yards right (+) or left (−) of the line at its closest; 0 when it crosses. */
  offLine: number
}

/** Within this many yards of the line, a hazard is in the way, not beside it. */
const ON_LINE_YARDS = 8

export function readHazard(h: Hazard, from: LngLat, toward: LngLat): HazardRead {
  const pts = h.b ? [h.a, h.b] : [h.a]
  const aa = pts.map((p) => alongAcross(from, toward, p))
  const dists = pts.map((p) => yardsBetween(from, p))
  const crosses =
    aa.some((x) => Math.abs(x.across) < ON_LINE_YARDS) || (aa.length === 2 && Math.sign(aa[0].across) !== Math.sign(aa[1].across))
  const closest = aa.reduce((m, x) => (Math.abs(x.across) < Math.abs(m.across) ? x : m))
  const meanAcross = aa.reduce((s, x) => s + x.across, 0) / aa.length
  return {
    hazard: h,
    side: crosses ? 'across' : meanAcross > 0 ? 'right' : 'left',
    reach: Math.min(...dists),
    clear: Math.max(...dists),
    nearAlong: Math.min(...aa.map((x) => x.along)),
    farAlong: Math.max(...aa.map((x) => x.along)),
    offLine: crosses ? 0 : closest.across,
  }
}

/** Farther off the line than this, trouble isn't in play. */
const IN_PLAY_ACROSS_YARDS = 45

/** Hazards ahead of you and up to just past the green, nearest first. */
export function hazardsInPlay(hazards: Hazard[] | undefined, from: LngLat, green: LngLat): HazardRead[] {
  if (!hazards?.length) return []
  const toGreen = yardsBetween(from, green)
  return hazards
    .map((h) => readHazard(h, from, green))
    // Trouble beside you or behind you (trees you're already level with) isn't on this shot.
    .filter((r) => r.farAlong > 5 && r.nearAlong < toGreen + 25 && Math.abs(r.offLine) <= IN_PLAY_ACROSS_YARDS)
    .filter((r) => r.side === 'across' || r.nearAlong >= 10)
    .sort((a, b) => a.nearAlong - b.nearAlong)
}

/** "Water right", "Bunker across", "Out of bounds left". */
export function hazardLabel(r: Pick<HazardRead, 'hazard' | 'side'>): string {
  return `${HAZARD_NAMES[r.hazard.kind]} ${r.side === 'across' ? 'across' : r.side}`
}

export interface ShotPlan {
  kind: 'approach' | 'tee'
  /** Where to aim. */
  at: LngLat
  /** Yards right (+) or left (−) of the line to the green middle, or to the landing spot. */
  shift: number
  /** How far out the aim spot is (the landing spot off the tee). */
  yards: number
  /** Why, in plain words: "your 7 Iron misses right", "water left of the green". */
  reasons: string[]
  /** A hazard the club doesn't handle, and what to do. */
  warning?: string
  /** A club that stays short of trouble the planned club would find. */
  safer?: Club
}

export interface PlanInput {
  from: LngLat
  green: LngLat
  club: Club
  /** What the club carries today, wind and air counted. Defaults to its carry. */
  carries?: number
  /** True when the green is in reach: aim at the green. Otherwise plan a landing spot. */
  approach: boolean
  hazards: HazardRead[]
  bag?: Club[]
  /** Your usual miss with this club, yards right (+) or left (−), when it's a real pattern. */
  clubMiss?: number
  /** The side you miss off the tee, when there's a clear one. */
  teeMiss?: 'left' | 'right'
  /** Yards to aim right (+) or left (−) for the crosswind. */
  windAim?: number
  /** Writes a distance in your units, e.g. "160 yd". */
  fmt?: (yards: number) => string
}

/** On a green, a shift bigger than this would aim off the putting surface. */
const GREEN_SHIFT_CAP = 6
/** In a fairway, about a third of its width. */
const FAIRWAY_SHIFT_CAP = 12
const MAX_MISS_ALLOWANCE = 5
const HAZARD_PUSH_GREEN = 4
const HAZARD_PUSH_FAIRWAY = 8
const TEE_MISS_PUSH = 8
/** Leave this much room when carrying or staying short of trouble. */
const SAFETY_YARDS = 8

const clamp = (n: number, cap: number) => Math.max(-cap, Math.min(cap, n))
const sideWord = (n: number) => (n > 0 ? 'right' : 'left')

export function planShot(p: PlanInput): ShotPlan {
  const toGreen = yardsBetween(p.from, p.green)
  const line = bearingBetween(p.from, p.green)
  const carries = Math.round(p.carries ?? p.club.carry)
  const fmt = p.fmt ?? ((y: number) => `${Math.round(y)} yd`)
  const reasons: string[] = []
  let push = 0
  let warning: string | undefined
  let safer: Club | undefined

  if (p.approach) {
    // Your usual miss: aim a little the other way, never the whole miss.
    if (p.clubMiss !== undefined && Math.abs(p.clubMiss) >= 3) {
      push -= Math.sign(p.clubMiss) * Math.min(MAX_MISS_ALLOWANCE, Math.round(Math.abs(p.clubMiss)))
      reasons.push(`your ${p.club.name} misses ${sideWord(p.clubMiss)}`)
    }
    // Trouble beside the green: favour the other side.
    const greenside = p.hazards.filter(
      (r) => r.side !== 'across' && r.farAlong >= toGreen - 30 && r.nearAlong <= toGreen + 15 && Math.abs(r.offLine) <= 30,
    )
    const left = greenside.filter((r) => r.side === 'left')
    const right = greenside.filter((r) => r.side === 'right')
    if (left.length && !right.length) {
      push += HAZARD_PUSH_GREEN
      reasons.push(`${HAZARD_NAMES[left[0].hazard.kind].toLowerCase()} left of the green`)
    } else if (right.length && !left.length) {
      push -= HAZARD_PUSH_GREEN
      reasons.push(`${HAZARD_NAMES[right[0].hazard.kind].toLowerCase()} right of the green`)
    } else if (left.length && right.length) {
      reasons.push('trouble on both sides of the green')
    }
    push = clamp(push, GREEN_SHIFT_CAP)
    // Something to carry on the way in.
    const front = p.hazards.find((r) => r.side === 'across' && r.nearAlong < toGreen - 3 && r.nearAlong > 10)
    if (front) {
      const need = Math.round(front.clearPlays ?? front.clear)
      if (carries < need + SAFETY_YARDS) {
        const name = HAZARD_NAMES[front.hazard.kind]
        const stopAt = Math.round((front.reachPlays ?? front.reach) - SAFETY_YARDS)
        safer = shortClub(p.bag, stopAt)
        warning = `${name} in front takes ${fmt(need)} to clear and your ${p.club.name} carries about ${fmt(carries)}. Take more club${
          safer ? `, or lay up short of it with your ${safer.name}` : ''
        }.`
      }
    }
  } else {
    const landing = Math.min(carries, Math.max(toGreen - 10, 0))
    const zone = p.hazards.filter((r) => r.nearAlong <= landing + 20 && r.farAlong >= landing - 30)
    const across = zone.find((r) => r.side === 'across')
    if (across) {
      const name = HAZARD_NAMES[across.hazard.kind]
      const reach = Math.round(across.reachPlays ?? across.reach)
      const clear = Math.round(across.clearPlays ?? across.clear)
      safer = shortClub(p.bag, reach - SAFETY_YARDS)
      if (carries < clear + SAFETY_YARDS) {
        warning = `${name} crosses from ${fmt(reach)} to ${fmt(clear)}, right where your ${p.club.name} lands (about ${fmt(carries)}).${
          safer ? ` Your ${safer.name} stays short of it.` : ''
        }`
      } else safer = undefined
    }
    const left = zone.filter((r) => r.side === 'left' && Math.abs(r.offLine) <= 35)
    const right = zone.filter((r) => r.side === 'right' && Math.abs(r.offLine) <= 35)
    if (left.length && !right.length) {
      push += HAZARD_PUSH_FAIRWAY
      reasons.push(`${HAZARD_NAMES[left[0].hazard.kind].toLowerCase()} left where it lands`)
    } else if (right.length && !left.length) {
      push -= HAZARD_PUSH_FAIRWAY
      reasons.push(`${HAZARD_NAMES[right[0].hazard.kind].toLowerCase()} right where it lands`)
    } else if (left.length && right.length) {
      reasons.push('trouble on both sides where it lands')
    }
    if (p.teeMiss) {
      push += p.teeMiss === 'right' ? -TEE_MISS_PUSH : TEE_MISS_PUSH
      reasons.push(`you miss ${p.teeMiss} off the tee`)
    }
    push = clamp(push, FAIRWAY_SHIFT_CAP)
    const shift = Math.round(push + (p.windAim ?? 0))
    if (p.windAim && Math.abs(p.windAim) >= 3) reasons.push('the crosswind')
    const spot = offset(p.from, landing * METERS_PER_YARD, line)
    return { kind: 'tee', at: shiftSpot(spot, shift, line), shift, yards: landing, reasons, warning, safer }
  }

  const shift = Math.round(push + (p.windAim ?? 0))
  if (p.windAim && Math.abs(p.windAim) >= 3) reasons.push('the crosswind')
  return { kind: 'approach', at: shiftSpot(p.green, shift, line), shift, yards: Math.round(toGreen), reasons, warning, safer }
}

function shiftSpot(spot: LngLat, yards: number, line: number): LngLat {
  return yards ? offset(spot, Math.abs(yards) * METERS_PER_YARD, line + (yards > 0 ? 90 : -90)) : spot
}

/** The longest club that carries no farther than this. */
function shortClub(bag: Club[] | undefined, maxCarry: number): Club | undefined {
  if (!bag || maxCarry < 40) return undefined
  return bag
    .filter((c) => c.enabled && c.carry > 0 && c.carry <= maxCarry)
    .sort((a, b) => b.carry - a.carry)[0]
}
