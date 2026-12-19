/**
 * "Plays like" distance: how far a shot effectively is once wind, a change
 * in height and the air temperature are counted. These are the rules of
 * thumb caddies use, not a ball-flight model, so the app shows each part of
 * the sum and calls the result an estimate.
 *
 * - Wind: each mph of headwind adds about 1% of the distance; each mph of
 *   tailwind takes off about 0.5% (a ball into the wind spins up and climbs,
 *   a ball downwind just loses some spin). Past about 20 mph a headwind
 *   costs more than this, so the app warns that the numbers are rough.
 *   Crosswind barely changes distance but moves the ball sideways: about
 *   0.5% of the distance per mph for a higher, spinnier amateur ball.
 * - Gusts: when they're 5+ mph above the steady wind, the app also works out
 *   the distance halfway to the gust, for "up to N in the gusts".
 * - Height: every 3 feet up adds a yard; every 3 feet down takes one off.
 *   Under 6 feet counts as level: the ground under a GPS fix isn't that exact.
 * - Temperature: cold air is denser. About 0.1% of the distance per °F
 *   below 70°F (a 150-yard shot at 50°F plays about 153), less when warmer.
 */

export interface Weather {
  /** Wind speed in mph, 10 m up, as the forecast reports it. */
  windMph: number
  gustMph?: number
  /** Direction the wind blows FROM, degrees clockwise from north. */
  windFromDeg: number
  tempF?: number
  /** When the reading is for (ms). */
  at: number
}

export interface PlaysLikeInput {
  /** Straight-line distance in yards. */
  yards: number
  /** Direction of the shot, degrees clockwise from north. */
  shotBearingDeg: number
  weather?: Weather
  /** Ground height in feet where you stand and where you're aiming. */
  fromFt?: number
  toFt?: number
  use?: { wind?: boolean; elevation?: boolean; temperature?: boolean }
}

export interface PlaysLike {
  yards: number
  /** Distance after every adjustment, rounded. */
  playsLike: number
  /** Yards added (or, negative, taken off) by each part. Rounded, so they add up. */
  wind?: number
  elevation?: number
  temperature?: number
  /** mph along the shot: positive = into you, negative = behind you. */
  headMph?: number
  /** mph across: positive = from the right (ball moves left), negative = from the left. */
  crossMph?: number
  /** Yards the crosswind moves the ball; aim this far into it. */
  driftYards?: number
  /** Plays-like halfway to the gusts, when the gusts make it longer. */
  gustPlaysLike?: number
  gustMph?: number
  /** Wind strong enough that the rules of thumb get rough. */
  strongWind?: boolean
  /** Height change in feet: positive = uphill. */
  riseFt?: number
  tempF?: number
}

export const HEAD_PCT_PER_MPH = 0.01
export const TAIL_PCT_PER_MPH = 0.005
export const DRIFT_PCT_PER_MPH = 0.005
export const FEET_PER_YARD = 3
/** Height changes smaller than this count as level. */
export const LEVEL_FT = 6
/** A bigger difference than this between two spots on a hole is bad data. */
export const MAX_RISE_FT = 150
export const TEMP_PCT_PER_F = 0.001
export const NEUTRAL_TEMP_F = 70
export const STRONG_WIND_MPH = 20
export const GUSTY_MPH = 5

/** Splits the wind into along-the-shot and across-the-shot parts. */
export function windComponents(windMph: number, windFromDeg: number, shotBearingDeg: number) {
  const rel = ((windFromDeg - shotBearingDeg) * Math.PI) / 180
  // Wind coming from straight down the target line is a headwind.
  const head = windMph * Math.cos(rel)
  // Wind from the right of the line (rel = +90°) pushes the ball left.
  const cross = windMph * Math.sin(rel)
  return { head: clean(head), cross: clean(cross) }
}

const windPct = (head: number) => (head >= 0 ? head * HEAD_PCT_PER_MPH : head * TAIL_PCT_PER_MPH)

export function playsLike(input: PlaysLikeInput): PlaysLike {
  const { yards, weather } = input
  const use = {
    wind: input.use?.wind ?? true,
    elevation: input.use?.elevation ?? true,
    temperature: input.use?.temperature ?? true,
  }
  const out: PlaysLike = { yards, playsLike: roundAway(yards) }
  let total = roundAway(yards)
  let gustExtra = 0

  if (use.wind && weather && Number.isFinite(weather.windMph)) {
    const { head, cross } = windComponents(weather.windMph, weather.windFromDeg, input.shotBearingDeg)
    out.wind = roundAway(yards * windPct(head))
    out.headMph = roundAway(head)
    out.crossMph = roundAway(cross)
    out.driftYards = roundAway(Math.abs(cross) * DRIFT_PCT_PER_MPH * yards)
    out.strongWind = weather.windMph >= STRONG_WIND_MPH || (weather.gustMph ?? 0) >= STRONG_WIND_MPH + 5
    total += out.wind
    // Gusts only matter here when they make the shot longer: into the wind.
    if (isNum(weather.gustMph) && weather.gustMph >= weather.windMph + GUSTY_MPH && head > 0 && weather.windMph > 0) {
      const halfway = weather.windMph + (weather.gustMph - weather.windMph) / 2
      const gustHead = head * (halfway / weather.windMph)
      gustExtra = roundAway(yards * windPct(gustHead)) - out.wind
      out.gustMph = roundAway(weather.gustMph)
    }
  }

  if (use.elevation && isNum(input.fromFt) && isNum(input.toFt)) {
    const rise = input.toFt - input.fromFt
    if (Math.abs(rise) <= MAX_RISE_FT) {
      out.riseFt = roundAway(rise)
      out.elevation = Math.abs(rise) < LEVEL_FT ? 0 : roundAway(rise / FEET_PER_YARD)
      total += out.elevation
    }
  }

  if (use.temperature && weather && isNum(weather.tempF)) {
    // Past these the rule of thumb stops holding; nobody's playing then anyway.
    const t = Math.min(Math.max(weather.tempF, 20), 110)
    out.tempF = roundAway(weather.tempF)
    out.temperature = roundAway(yards * TEMP_PCT_PER_F * (NEUTRAL_TEMP_F - t))
    total += out.temperature
  }

  out.playsLike = Math.max(0, total)
  if (gustExtra >= 2) out.gustPlaysLike = out.playsLike + gustExtra
  return out
}

/** True when nothing in the sum changes the distance by more than a yard. */
export function makesNoDifference(p: PlaysLike): boolean {
  return Math.abs(p.playsLike - roundAway(p.yards)) <= 1 && !p.gustPlaysLike && (p.driftYards ?? 0) < 3
}

/** Plain words for the wind relative to the shot, e.g. "9 mph into you, from the right". */
export function describeWind(p: PlaysLike): string | undefined {
  if (p.headMph === undefined || p.crossMph === undefined) return undefined
  const head = Math.abs(p.headMph)
  const cross = Math.abs(p.crossMph)
  // Under 2 mph either way isn't worth a word.
  if (head < 2 && cross < 2) return 'Calm'
  const parts: string[] = []
  if (head >= 2) parts.push(`${head} mph ${p.headMph > 0 ? 'into you' : 'behind you'}`)
  if (cross >= 2) parts.push(`${cross} mph from the ${p.crossMph > 0 ? 'right' : 'left'}`)
  let s = parts.join(', ')
  if (p.gustMph) s += `, gusts ${p.gustMph}`
  return s
}

/** Which side to allow for the crosswind; nothing when it's too small to matter. */
export function aimSide(p: PlaysLike): 'left' | 'right' | undefined {
  if (!p.driftYards || p.driftYards < 3 || p.crossMph === undefined) return undefined
  // Wind from the right moves the ball left, so aim right.
  return p.crossMph > 0 ? 'right' : 'left'
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clean = (n: number) => (Math.abs(n) < 1e-9 ? 0 : n)
/** Rounds halves away from zero, so +4.5 and −4.5 come out the same size. */
export const roundAway = (n: number) => Math.sign(n) * Math.round(Math.abs(n))
