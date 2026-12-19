/**
 * "Plays like" distance: how far a shot effectively is once wind, a change
 * in height and the air temperature are counted. These are the rules of
 * thumb tour caddies use, not a ball-flight model, so the app shows each
 * part of the sum and calls the result an estimate.
 *
 * - Wind: each mph of headwind adds about 1% of the distance; each mph of
 *   tailwind takes off about 0.5% (a ball into the wind spins up and climbs,
 *   a ball downwind just loses some spin). Crosswind doesn't change the
 *   distance much but moves the ball sideways: about 0.4% of the distance
 *   per mph, so aim into it.
 * - Height: every 3 feet up adds a yard; every 3 feet down takes one off.
 * - Temperature: cold air is denser. About 0.15% of the distance per °F
 *   below 70°F (a 150-yard shot at 50°F plays about 155), less when warmer.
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
  /** Height change in feet: positive = uphill. */
  riseFt?: number
  tempF?: number
}

export const HEAD_PCT_PER_MPH = 0.01
export const TAIL_PCT_PER_MPH = 0.005
export const DRIFT_PCT_PER_MPH = 0.004
export const FEET_PER_YARD = 3
export const TEMP_PCT_PER_F = 0.0015
export const NEUTRAL_TEMP_F = 70

/** Splits the wind into along-the-shot and across-the-shot parts. */
export function windComponents(windMph: number, windFromDeg: number, shotBearingDeg: number) {
  const rel = ((windFromDeg - shotBearingDeg) * Math.PI) / 180
  // Wind coming from straight down the target line is a headwind.
  const head = windMph * Math.cos(rel)
  // Wind from the right of the line (rel = +90°) pushes the ball left.
  const cross = windMph * Math.sin(rel)
  return { head: clean(head), cross: clean(cross) }
}

export function playsLike(input: PlaysLikeInput): PlaysLike {
  const { yards, weather } = input
  const use = { wind: true, elevation: true, temperature: true, ...input.use }
  const out: PlaysLike = { yards, playsLike: roundAway(yards) }
  let total = roundAway(yards)

  if (use.wind && weather && Number.isFinite(weather.windMph)) {
    const { head, cross } = windComponents(weather.windMph, weather.windFromDeg, input.shotBearingDeg)
    const pct = head >= 0 ? head * HEAD_PCT_PER_MPH : head * TAIL_PCT_PER_MPH
    out.wind = roundAway(yards * pct)
    out.headMph = roundAway(head)
    out.crossMph = roundAway(cross)
    out.driftYards = roundAway(Math.abs(cross) * DRIFT_PCT_PER_MPH * yards)
    total += out.wind
  }

  if (use.elevation && isNum(input.fromFt) && isNum(input.toFt)) {
    const rise = input.toFt - input.fromFt
    out.riseFt = roundAway(rise)
    out.elevation = roundAway(rise / FEET_PER_YARD)
    total += out.elevation
  }

  if (use.temperature && weather && isNum(weather.tempF)) {
    // Past these the rule of thumb stops holding; nobody's playing then anyway.
    const t = Math.min(Math.max(weather.tempF, 20), 110)
    out.tempF = roundAway(weather.tempF)
    out.temperature = roundAway(yards * TEMP_PCT_PER_F * (NEUTRAL_TEMP_F - t))
    total += out.temperature
  }

  out.playsLike = Math.max(0, total)
  return out
}

/** Plain words for the wind relative to the shot, e.g. "9 mph into you, from the right". */
export function describeWind(p: PlaysLike): string | undefined {
  if (p.headMph === undefined || p.crossMph === undefined) return undefined
  const head = Math.abs(p.headMph)
  const cross = Math.abs(p.crossMph)
  if (head < 1 && cross < 1) return 'Calm'
  const parts: string[] = []
  if (head >= 1) parts.push(`${head} mph ${p.headMph > 0 ? 'into you' : 'behind you'}`)
  if (cross >= 1) parts.push(`${cross} mph from the ${p.crossMph > 0 ? 'right' : 'left'}`)
  return parts.join(', ')
}

/** Which way to aim for the crosswind, or nothing when it's too small to matter. */
export function aimForWind(p: PlaysLike): string | undefined {
  if (!p.driftYards || p.driftYards < 2 || p.crossMph === undefined) return undefined
  // Wind from the right moves the ball left, so aim right.
  return `Aim ${p.driftYards} yd ${p.crossMph > 0 ? 'right' : 'left'}`
}

/** Compass name for a "wind from" direction. */
export function compass(deg: number): string {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return names[roundAway((((deg % 360) + 360) % 360) / 45) % 8]
}

/** Rounds halves away from zero, so +4.5 and −4.5 come out the same size. */
const roundAway = (n: number) => Math.sign(n) * Math.round(Math.abs(n))
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clean = (n: number) => (Math.abs(n) < 1e-9 ? 0 : n)
