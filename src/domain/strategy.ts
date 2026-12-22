import { bearingBetween, offset, yardsBetween, METERS_PER_YARD } from '../geo/geo'
import type { Club, Hazard, HazardKind, LngLat } from './types'

/**
 * The caddy's game plan for one shot: where the trouble is, how far it is
 * to reach and to clear it, and where to aim. Everything is measured along
 * the line from where you are to the green (or to your fairway target).
 */

export const HAZARD_NAMES: Record<HazardKind, string> = {
  water: 'Water',
  bunker: 'Bunker',
  trees: 'Trees',
  ob: 'Out of bounds',
}

/** How much a hazard costs you: OB is stroke and distance, a bunker is a hard next shot. */
export const HAZARD_WEIGHT: Record<HazardKind, number> = { ob: 3, water: 2, trees: 1.5, bunker: 1 }

/** Water and OB cost a stroke. These are the only ones worth laying up for. */
export const isPenalty = (k: HazardKind) => k === 'water' || k === 'ob'

/** How deep a hazard usually is along your line, when you mapped where it crosses rather than its banks. */
const DEPTH_YARDS: Record<HazardKind, number> = { water: 12, bunker: 8, trees: 10, ob: 10 }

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
  /**
   * Across your line: yards along it to the near bank and the far bank.
   * Beside it: straight yards to where it starts (ahead of you) and ends.
   */
  reach: number
  clear: number
  /** The same two, as they play today (wind and temperature), when known. */
  reachPlays?: number
  clearPlays?: number
  /** Yards along the line of play to the near and far ends of the part ahead of you. */
  nearAlong: number
  farAlong: number
  /** Yards right (+) or left (−) of the line at its closest; 0 when it crosses. */
  offLine: number
  /** A side hazard that starts beside or behind you and runs on ahead. */
  alongside?: boolean
  /** Mapped as one spot. */
  spot?: boolean
}

/** Within this many yards of the line, a hazard is in the way, not beside it. */
const ON_LINE_YARDS = 8
/** Trouble has to reach at least this far ahead of you to be on this shot. */
const AHEAD_YARDS = 10

type AA = { along: number; across: number }
const lerp = (p: AA, q: AA, along: number): AA => {
  const t = (along - p.along) / (q.along - p.along)
  return { along, across: p.across + t * (q.across - p.across) }
}

/**
 * How a hazard sits against the line from `from` toward `toward`. It only
 * counts as across your line when it meets the line between you and
 * `maxAlong` (just past the green); otherwise it's beside it.
 */
export function readHazard(h: Hazard, from: LngLat, toward: LngLat, maxAlong = Infinity): HazardRead {
  const aa = (h.b ? [h.a, h.b] : [h.a]).map((p) => alongAcross(from, toward, p))
  const depth = DEPTH_YARDS[h.kind]

  // Where it meets the line ahead of you: ends that sit on it, and where it crosses from one side to the other.
  const hits = aa.filter((x) => Math.abs(x.across) < ON_LINE_YARDS).map((x) => x.along)
  if (aa.length === 2 && aa[0].across * aa[1].across < 0) hits.push(crossingAlong(aa[0], aa[1]))
  const ahead = hits.filter((a) => a > 0 && a <= maxAlong)
  if (ahead.length) {
    const lo = Math.min(...ahead)
    const hi = Math.max(...ahead)
    // Two taps on the line are its near and far banks. One crossing point gets a usual depth either side.
    const [near, far] = hi - lo >= 5 ? [lo, hi] : [(lo + hi) / 2 - depth / 2, (lo + hi) / 2 + depth / 2]
    const n = Math.max(near, 0)
    return { hazard: h, side: 'across', reach: n, clear: far, nearAlong: n, farAlong: far, offLine: 0, spot: !h.b }
  }

  // Beside the line: only the part from just ahead of you to just past the green.
  let [p, q] = aa.length === 2 ? [...aa].sort((x, y) => x.along - y.along) : [aa[0], aa[0]]
  let alongside = false
  if (p !== q && p.along < AHEAD_YARDS && q.along > AHEAD_YARDS) {
    p = lerp(p, q, AHEAD_YARDS)
    alongside = true
  }
  if (p !== q && q.along > maxAlong && p.along < maxAlong) q = lerp(p, q, maxAlong)
  const dist = (x: AA) => Math.hypot(x.along, x.across)
  const closest = Math.abs(p.across) <= Math.abs(q.across) ? p : q
  return {
    hazard: h,
    side: p.across + q.across > 0 ? 'right' : 'left',
    reach: dist(p),
    clear: dist(q),
    nearAlong: p.along,
    farAlong: q.along,
    offLine: closest.across,
    alongside,
    spot: !h.b,
  }
}

function crossingAlong(p: AA, q: AA): number {
  const t = p.across / (p.across - q.across)
  return p.along + t * (q.along - p.along)
}

/** Farther off the line than this, trouble isn't in play. */
const IN_PLAY_ACROSS_YARDS = 45

/** Hazards ahead of you and up to just past the green (or `maxAlong`), nearest first. */
export function hazardsInPlay(hazards: Hazard[] | undefined, from: LngLat, toward: LngLat, maxAlong?: number): HazardRead[] {
  if (!hazards?.length) return []
  const limit = maxAlong ?? yardsBetween(from, toward) + 25
  return hazards
    .map((h) => readHazard(h, from, toward, limit))
    .filter((r) => r.farAlong >= AHEAD_YARDS && r.nearAlong <= limit && Math.abs(r.offLine) <= IN_PLAY_ACROSS_YARDS)
    .sort((a, b) => a.nearAlong - b.nearAlong)
}

/** "Water right", "Bunker across", "Out of bounds left". */
export function hazardLabel(r: Pick<HazardRead, 'hazard' | 'side'>): string {
  return `${HAZARD_NAMES[r.hazard.kind]} ${r.side === 'across' ? 'across' : r.side}`
}

/** Water or OB across your line, just past the green: no clubbing up. */
export function troubleLong(hazards: HazardRead[], toGreen: number): HazardRead | undefined {
  return hazards.find((r) => r.side === 'across' && isPenalty(r.hazard.kind) && r.nearAlong >= toGreen - 5 && r.nearAlong <= toGreen + 15)
}

export interface ShotPlan {
  kind: 'approach' | 'tee'
  /** The club this plan is for. */
  club: string
  /** Where to aim. */
  at: LngLat
  /** Yards right (+) or left (−) of the line to the green middle, or of the landing spot. */
  shift: number
  /** How far out the aim spot is (where the ball lands, for a tee shot or lay-up). */
  yards: number
  /** A tee shot or lay-up: about how far it leaves to the green. */
  leaves?: number
  /** Tee shot or lay-up measured toward your fairway target, not the green. */
  toFairway?: boolean
  /**
   * False when the spot can't be trusted: a tee shot on a par 4 or 5 with no
   * fairway target, which may be a dogleg. Then only the side is advice.
   */
  exact: boolean
  /** Why, in plain words: "your 7 Iron misses right", "water left of the green". */
  reasons: string[]
  /** A hazard the club doesn't handle, and what to do. */
  warning?: string
  /** A club that stays short of trouble the planned club would find. */
  safer?: Club
  /** An approach: a longer club that carries the trouble in front. */
  more?: Club
}

export interface PlanInput {
  from: LngLat
  green: LngLat
  club: Club
  /**
   * Tee shots and lay-ups: what the club really carries today, wind and air
   * counted. Defaults to its carry. Compared with the hazards' real distances.
   */
  carries?: number
  /** True when the green is in reach: aim at the green. Otherwise plan a landing spot. */
  approach: boolean
  /** Hazards measured toward the green (with plays-like when known). */
  hazards: HazardRead[]
  /** Your fairway target for this hole, with the hazards measured toward it, when you're short of it. */
  fairway?: { at: LngLat; hazards: HazardRead[] }
  /** A tee shot on a par 4 or 5 with no fairway target: it may be a dogleg. */
  maybeDogleg?: boolean
  bag?: Club[]
  /** The distance you like to have left into a green. Your full wedge when not set. */
  prefer?: number
  /** Your usual miss with this club, yards right (+) or left (−), when it's a real pattern. */
  clubMiss?: number
  /** The side you miss off the tee, when there's a clear one. */
  teeMiss?: 'left' | 'right'
  /** Yards to aim right (+) or left (−) for the crosswind. */
  windAim?: number
  /** Share of the club's distance you get from this lie, from your own shots. */
  lieFactor?: number
  /** Why this shot can't be counted on to carry water or OB: the lie, or how often you mishit the club. */
  doubt?: string
  /** Writes a distance in your units, e.g. "160 yd". */
  fmt?: (yards: number) => string
}

/** About half a green: a bigger shift would aim off the putting surface. */
const GREEN_SHIFT_CAP = 8
/** In a fairway, about a third of its width. */
const FAIRWAY_SHIFT_CAP = 12
/** With the crosswind added. */
const GREEN_TOTAL_CAP = 12
const FAIRWAY_TOTAL_CAP = 20
const MAX_MISS_ALLOWANCE = 5
const PUSH_GREEN_PENALTY = 7
const PUSH_GREEN_OTHER = 4
const PUSH_FAIRWAY = 8
/** Trouble on both sides, one worse: lean this far toward the lighter side. */
const LEAN = 3
const TEE_MISS_PUSH = 8
/** Room to leave when carrying or staying short of trouble. */
export const margin = (k: HazardKind) => (isPenalty(k) ? 10 : 5)
/** How far off the line side trouble is still in play where a drive lands. OB is in play wider. */
const sideReach = (k: HazardKind) => (k === 'ob' ? 45 : 35)

/** About how far a club rolls after it lands, for a mid handicapper on a fairway. */
export function rollYards(c: Club): number {
  const n = c.name.toLowerCase()
  if (n.includes('driver') || n.includes('wood')) return 20
  if (n.includes('hybrid') || /\b[1-5] ?iron\b/.test(n)) return 12
  if (n.includes('iron')) return 6
  return 3
}

const clamp = (n: number, cap: number) => Math.max(-cap, Math.min(cap, n))
const sideWord = (n: number) => (n > 0 ? 'right' : 'left')
const lower = (k: HazardKind) => HAZARD_NAMES[k].toLowerCase()
const heaviest = (rs: HazardRead[]) =>
  rs.reduce<HazardRead | undefined>((m, r) => (!m || HAZARD_WEIGHT[r.hazard.kind] > HAZARD_WEIGHT[m.hazard.kind] ? r : m), undefined)
/** Worst first: what it costs you, then the nearest. */
const worstFirst = (a: HazardRead, b: HazardRead) => HAZARD_WEIGHT[b.hazard.kind] - HAZARD_WEIGHT[a.hazard.kind] || a.nearAlong - b.nearAlong

/**
 * Lean away from trouble on one side. With trouble on both, lean toward the
 * lighter side. Returns the push and the side (−1 left, +1 right) of water
 * or OB being steered away from, so the wind can't aim you back at it.
 */
function sidePush(left: HazardRead[], right: HazardRead[], push: (r: HazardRead) => number, where: string, reasons: string[]) {
  const l = heaviest(left)
  const r = heaviest(right)
  if (l && !r) {
    reasons.push(`${lower(l.hazard.kind)} left ${where}`)
    return { push: push(l), danger: isPenalty(l.hazard.kind) ? -1 : 0 }
  }
  if (r && !l) {
    reasons.push(`${lower(r.hazard.kind)} right ${where}`)
    return { push: -push(r), danger: isPenalty(r.hazard.kind) ? 1 : 0 }
  }
  if (l && r) {
    const lw = HAZARD_WEIGHT[l.hazard.kind]
    const rw = HAZARD_WEIGHT[r.hazard.kind]
    if (lw === rw) {
      reasons.push(`trouble on both sides ${where}`)
      return { push: 0, danger: 0 }
    }
    const worse = lw > rw ? l : r
    const lighter = lw > rw ? r : l
    reasons.push(`${lower(worse.hazard.kind)} ${worse.side}, only ${lower(lighter.hazard.kind)} ${lighter.side}`)
    return { push: lw > rw ? LEAN : -LEAN, danger: isPenalty(worse.hazard.kind) ? (lw > rw ? -1 : 1) : 0 }
  }
  return { push: 0, danger: 0 }
}

/**
 * Adds the crosswind, but never aims past the middle toward water or OB:
 * aim straight and let the wind move the ball to the safe side.
 */
function withWind(push: number, wind: number, danger: number, cap: number, reasons: string[], troubleKind?: HazardKind): number {
  let shift = push + wind
  if (danger && Math.sign(shift) === danger) {
    shift = 0
    if (Math.abs(wind) >= 3 && Math.sign(wind) === danger) reasons.push(`the wind moves it away from the ${troubleKind ? lower(troubleKind) : 'trouble'}`)
  } else if (Math.abs(wind) >= 3) reasons.push('the crosswind')
  return Math.round(clamp(shift, cap))
}

export function planShot(p: PlanInput): ShotPlan {
  const toGreen = yardsBetween(p.from, p.green)
  const fmt = p.fmt ?? ((y: number) => `${Math.round(y)} yd`)
  const reasons: string[] = []
  const wind = p.windAim ?? 0
  let warning: string | undefined
  let safer: Club | undefined
  let more: Club | undefined

  if (p.approach) {
    const line = bearingBetween(p.from, p.green)
    // Approaches use the club's still-air carry against the hazards as they play today.
    const carry = p.club.carry * (p.lieFactor ?? 1)
    let push = 0
    // Your usual miss: aim a little the other way, never the whole miss.
    if (p.clubMiss !== undefined && Math.abs(p.clubMiss) >= 3) {
      push -= Math.sign(p.clubMiss) * Math.min(MAX_MISS_ALLOWANCE, Math.round(Math.abs(p.clubMiss)))
      reasons.push(`your ${p.club.name} misses ${sideWord(p.clubMiss)}`)
    }
    // Trouble beside the green: favor the other side.
    const greenside = p.hazards.filter(
      (r) => r.side !== 'across' && r.farAlong >= toGreen - 30 && r.nearAlong <= toGreen + 15 && Math.abs(r.offLine) <= 30,
    )
    const side = sidePush(
      greenside.filter((r) => r.side === 'left'),
      greenside.filter((r) => r.side === 'right'),
      (r) => (isPenalty(r.hazard.kind) ? PUSH_GREEN_PENALTY : PUSH_GREEN_OTHER),
      'of the green',
      reasons,
    )
    push = clamp(push + side.push, GREEN_SHIFT_CAP)
    const long = troubleLong(p.hazards, toGreen)
    if (long) reasons.push(`${lower(long.hazard.kind)} long`)

    // Anything to carry on the way in, worst first.
    const inFront = p.hazards
      .filter((r) => r.side === 'across' && r.nearAlong > AHEAD_YARDS && r.nearAlong < toGreen - 3)
      .filter((r) => {
        const m = margin(r.hazard.kind)
        // Not a sure strike: any water or OB you have to carry is a problem.
        if (p.doubt && isPenalty(r.hazard.kind) && carry > (r.reachPlays ?? r.reach) - m) return true
        // A club that stays well short is a lay-up on purpose, not a problem.
        return carry < (r.clearPlays ?? r.clear) + m && carry > (r.reachPlays ?? r.reach) - m
      })
      .sort(worstFirst)
    const front = inFront[0]
    if (front) {
      const k = front.hazard.kind
      const need = Math.round(front.clearPlays ?? front.clear)
      const reach = (front.reachPlays ?? front.reach) - margin(k)
      // The club that carries it with a little room, without flying the green.
      const clears = carry >= need + margin(k)
      more = clears || p.doubt ? undefined : longerClub(p.bag, p.club, need + 5, Math.round(toGreen) + 15)
      const intro = p.doubt && isPenalty(k) ? `${HAZARD_NAMES[k]} in front takes ${fmt(need)} to clear, and ${p.doubt}.` : `${HAZARD_NAMES[k]} in front takes ${fmt(need)} to clear and your ${p.club.name} carries about ${fmt(carry)}.`
      if (isPenalty(k)) {
        // Lay up to a full wedge, not just short of it: then the next shot is a full swing.
        safer = reach < toGreen - 20 ? layupClub(p.bag, p.club, reach, toGreen, p.prefer) : undefined
        const options = p.doubt ? [safer ? `the safe play is to lay up short of it with your ${safer.name}` : 'favor the side with the least of it to carry'] : [more ? `take your ${more.name}` : 'take more club', safer ? `lay up short of it with your ${safer.name}` : '']
        warning = `${intro} ${cap(options.filter(Boolean).join(', or '))}.`
      } else warning = `${intro} ${more ? `Take your ${more.name}` : 'Take one more club'}, or play to the open side.`
    }
    const danger = side.danger
    const shift = withWind(push, wind, danger, GREEN_TOTAL_CAP, reasons, heaviest(greenside.filter((r) => (danger < 0 ? r.side === 'left' : r.side === 'right')))?.hazard.kind)
    return { kind: 'approach', club: p.club.name, at: shiftSpot(p.green, shift, line), shift, yards: Math.round(toGreen), exact: true, reasons, warning, safer, more }
  }

  // A tee shot or lay-up: plan where it lands.
  const lineTo = p.fairway?.at ?? p.green
  const reads = p.fairway?.hazards ?? p.hazards
  const line = bearingBetween(p.from, lineTo)
  // Real carry in today's wind, against the hazards' real distances.
  const carries = Math.round(p.carries ?? p.club.carry)
  const finishes = carries + rollYards(p.club)
  const landing = Math.round(Math.min(carries, Math.max(toGreen - 10, 0)))

  // Trouble across the line that the ball lands in, rolls into, or only just carries.
  const across = reads
    .filter((r) => r.side === 'across')
    .filter((r) => finishes > r.reach - margin(r.hazard.kind) && ((p.doubt && isPenalty(r.hazard.kind)) || carries < r.clear + margin(r.hazard.kind)))
    .sort(worstFirst)[0]
  if (across) {
    const k = across.hazard.kind
    const where = across.spot ? `at about ${fmt(across.reach + DEPTH_YARDS[k] / 2)}` : `from ${fmt(across.reach)} to ${fmt(across.clear)}`
    const how =
      carries < across.reach ? `flies about ${fmt(carries)} and can roll into it`
      : carries < across.clear ? `lands about ${fmt(carries)}, right in it`
      : `flies about ${fmt(carries)}, only just over it`
    if (isPenalty(k)) {
      safer = layupClub(p.bag, p.club, across.reach - margin(k))
      const sure = carries >= across.clear + margin(k)
      warning = sure
        ? `${HAZARD_NAMES[k]} crosses ${where}, and ${p.doubt}.${safer ? ` The safe play is your ${safer.name}, short of it.` : ''}`
        : `${HAZARD_NAMES[k]} crosses ${where}. Your ${p.club.name} ${how}.${safer ? ` Your ${safer.name} stays short of it.` : ''}`
    } else warning = `${HAZARD_NAMES[k]} crosses ${where}, and your ${p.club.name} ${how}.`
  }

  // Trouble beside where it lands.
  const zone = reads.filter(
    (r) => r.side !== 'across' && r.nearAlong <= landing + 20 && r.farAlong >= landing - 30 && Math.abs(r.offLine) <= sideReach(r.hazard.kind),
  )
  const side = sidePush(
    zone.filter((r) => r.side === 'left'),
    zone.filter((r) => r.side === 'right'),
    () => PUSH_FAIRWAY,
    'where it lands',
    reasons,
  )
  let push = side.push
  if (p.teeMiss) {
    push += p.teeMiss === 'right' ? -TEE_MISS_PUSH : TEE_MISS_PUSH
    reasons.push(`you miss ${p.teeMiss} off the tee`)
  }
  push = clamp(push, FAIRWAY_SHIFT_CAP)
  const danger = side.danger
  const shift = withWind(push, wind, danger, FAIRWAY_TOTAL_CAP, reasons, heaviest(zone.filter((r) => (danger < 0 ? r.side === 'left' : r.side === 'right')))?.hazard.kind)
  const spot = offset(p.from, landing * METERS_PER_YARD, line)
  return {
    kind: 'tee',
    club: p.club.name,
    at: shiftSpot(spot, shift, line),
    shift,
    yards: landing,
    leaves: Math.round(yardsBetween(spot, p.green)),
    toFairway: Boolean(p.fairway),
    exact: Boolean(p.fairway) || !p.maybeDogleg,
    reasons,
    warning,
    safer,
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function shiftSpot(spot: LngLat, yards: number, line: number): LngLat {
  return yards ? offset(spot, Math.abs(yards) * METERS_PER_YARD, line + (yards > 0 ? 90 : -90)) : spot
}

const playable = (bag: Club[] | undefined) => (bag ?? []).filter((c) => c.enabled && c.carry > 0)

/**
 * A club shorter than the one in hand that finishes, roll and all, no
 * farther than `maxFinish`. With `toGreen`, the one that leaves closest to a
 * full wedge (or to `prefer`, the distance you like); otherwise the longest.
 */
export function layupClub(bag: Club[] | undefined, inHand: Club, maxFinish: number, toGreen?: number, prefer?: number): Club | undefined {
  if (maxFinish < 40) return undefined
  const fits = playable(bag).filter((c) => c.carry < inHand.carry && c.carry + rollYards(c) <= maxFinish)
  if (!fits.length) return undefined
  // Leaving a full wedge only makes sense with a full swing to get there.
  const full = fits.filter((c) => c.carry >= 90)
  if (toGreen === undefined || !full.length) return fits.sort((a, b) => b.carry - a.carry)[0]
  const wedge = prefer ?? fullWedge(bag)
  const leave = (c: Club) => toGreen - c.carry - rollYards(c)
  return full.sort((a, b) => Math.abs(leave(a) - wedge) - Math.abs(leave(b) - wedge))[0]
}

/** Your full wedge: the longest club that carries 115 or less. */
export const fullWedge = (bag: Club[] | undefined): number =>
  playable(bag).filter((c) => c.carry <= 115).sort((a, b) => b.carry - a.carry)[0]?.carry ?? 100

/** The shortest club that carries at least `need` but not past `max`. */
function longerClub(bag: Club[] | undefined, inHand: Club, need: number, max: number): Club | undefined {
  return playable(bag)
    .filter((c) => c.carry > inHand.carry && c.carry >= need && c.carry <= max)
    .sort((a, b) => a.carry - b.carry)[0]
}
