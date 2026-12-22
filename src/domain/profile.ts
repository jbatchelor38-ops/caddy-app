import { isCleanLie, fromLie } from './lie'
import { clubStats, isWedge, matchClub, measureShot, middleOf, statsForClub, weakGps } from './learning'
import type { ClubStats } from './learning'
import type { BallLie, Club, Shot } from './types'

/**
 * The real-world side of a club: every honest result, mishits and all. The
 * clean-strike side (ClubStats) says how far a good one goes; this says how
 * often you get one, and is used to judge risk, never distance.
 */

/** A full swing that finishes under this share of the club's distance is a poor one, marked or not. */
const POOR_SHARE = 0.75
/** Recent shots the odds are judged on: your swing two years ago isn't today's. */
export const PROFILE_WINDOW = 30
/** Fewer results than this say nothing about the odds. */
export const MIN_PROFILE_SHOTS = 10
/** At least this share of poor ones makes a club a gamble over water. */
export const RISKY_RATE = 0.4
/** Another club has to be this much steadier before the caddy switches to it. */
const STEADIER_BY = 0.25
/** The most distance a steadier club may give up. */
const STEADIER_MAX_YARDS = 30
/** Shots from a lie, over all clubs, before the caddy counts what it costs you. */
export const MIN_LIE_SHOTS = 8

export type Confidence = 'early' | 'fair' | 'good'

export interface RealWorld {
  /** Results judged: the most recent ones, part swings and punches left out. */
  shots: number
  mishits: number
  rate: number
  /** The middle 60% of everything, mishits included: what to expect on the course. */
  low: number
  high: number
  /** Of the shots with an aim point: more than 8 yards off line, each side. */
  aimed: number
  left: number
  right: number
  confidence: Confidence
}

const confidence = (n: number): Confidence => (n >= 20 ? 'good' : n >= MIN_PROFILE_SHOTS ? 'fair' : 'early')

const shotsWith = (shots: Shot[], club: Club) => shots.filter((s) => s.clubId === club.id || matchClub(s.clubName, [club]))

/** A full swing whose result counts, good or bad. */
const honest = (s: Shot) => !s.partial && s.lie !== 'recovery' && s.lie !== 'greensideBunker'

export function realWorld(shots: Shot[], club: Club, clean: ClubStats | undefined): RealWorld | undefined {
  // What a good one goes: your own clean strikes when there are enough, else the bag.
  const usual = clean && clean.count >= 5 ? clean.middle : club.carry
  if (!(usual > 0)) return undefined
  const results = shotsWith(shots, club)
    .filter(honest)
    .sort((a, b) => b.at - a.at)
    .flatMap((s) => {
      const r = measureShot(s)
      if (!r) return []
      if (s.excluded) return [{ r, poor: true }]
      const short = r.stock < usual * POOR_SHARE
      // Not marked, and short: a wedge was most likely a part swing, and so was
      // anything aimed at a near target. Neither says you missed it.
      if (short && (isWedge(club.name) || (s.aimYards !== undefined && s.aimYards < usual * POOR_SHARE))) return []
      // Much too long is a GPS slip or the wrong club, not a result.
      if (r.stock > usual * 1.3) return []
      return [{ r, poor: short }]
    })
    .slice(0, PROFILE_WINDOW)
  if (!results.length) return undefined
  const yards = results.map((x) => x.r.yards).sort((a, b) => a - b)
  const aimed = results.filter((x) => x.r.lateral !== undefined)
  const mishits = results.filter((x) => x.poor).length
  return {
    shots: results.length,
    mishits,
    rate: mishits / results.length,
    low: yards[Math.floor(yards.length * 0.2)],
    high: yards[Math.ceil(yards.length * 0.8) - 1],
    aimed: aimed.length,
    left: aimed.filter((x) => x.r.lateral! < -8).length,
    right: aimed.filter((x) => x.r.lateral! > 8).length,
    confidence: confidence(results.length),
  }
}

/** Enough results, and too many poor ones to trust over trouble. */
export const isRisky = (p: RealWorld | undefined): boolean => Boolean(p && p.shots >= MIN_PROFILE_SHOTS && p.rate >= RISKY_RATE)

/** "8 of your last 14 Hybrid shots were mishits" */
export const riskWords = (p: RealWorld, clubName: string) => `${p.mishits} of your last ${p.shots} ${clubName} shots were mishits`

export interface Steadier {
  club: Club
  /** The club it replaces, and why. */
  instead: Club
  why: string
}

/**
 * For a shot that's only about getting down the hole (a drive, a lay-up): a
 * slightly shorter club you strike far more reliably, when your shots with
 * both clearly say so.
 */
export function steadierClub(club: Club, choices: Club[], shots: Shot[], stats: ClubStats[]): Steadier | undefined {
  const mine = realWorld(shots, club, statsForClub(stats, club))
  if (!mine || !isRisky(mine)) return undefined
  const other = choices
    .filter((c) => c.enabled && c.carry > 0 && c.carry < club.carry && c.carry >= club.carry - STEADIER_MAX_YARDS)
    .sort((a, b) => b.carry - a.carry)
    .find((c) => {
      const p = realWorld(shots, c, statsForClub(stats, c))
      return p !== undefined && p.shots >= MIN_PROFILE_SHOTS && p.rate <= mine.rate - STEADIER_BY
    })
  if (!other) return undefined
  const p = realWorld(shots, other, statsForClub(stats, other))!
  return { club: other, instead: club, why: `${riskWords(mine, club.name)}, against ${p.mishits} of ${p.shots} with your ${other.name}.` }
}

export interface LieRead {
  /** Share of your usual distance you get from this lie, 0.75 to 1. */
  factor: number
  shots: number
}

/**
 * What a lie costs you in distance, from your own shots: each one against
 * that club's clean distance, over all your clubs together. Nothing until
 * there are enough, and never a gain: a flyer isn't something to plan on.
 */
export function lieFactor(shots: Shot[], stats: ClubStats[], lie: BallLie | undefined): LieRead | undefined {
  if (!lie || isCleanLie(lie) || lie === 'greensideBunker' || lie === 'recovery') return undefined
  const shares = shots.flatMap((s) => {
    if (s.lie !== lie || s.excluded || weakGps(s)) return []
    const clean = stats.find((x) => x.count >= 5 && (x.name === s.clubName || matchClub(s.clubName, [{ id: '', name: x.name, carry: 1, enabled: true }])))
    const r = measureShot(s)
    const share = clean && r ? r.stock / clean.middle : undefined
    return share !== undefined && share >= 0.5 && share <= 1.3 ? [share] : []
  })
  if (shares.length < MIN_LIE_SHOTS) return undefined
  const factor = Math.max(0.75, Math.min(1, middleOf(shares)))
  return { factor: factor > 0.97 ? 1 : factor, shots: shares.length }
}

/** "From deep rough your shots go about 12% shorter (9 shots), so that's counted." */
export const lieFactorWords = (lie: BallLie, r: LieRead): string => {
  const from = fromLie(lie)
  return `${from.charAt(0).toUpperCase()}${from.slice(1)} your own shots go ${r.factor < 1 ? `about ${Math.round((1 - r.factor) * 100)}% shorter` : 'about as far as usual'} (${r.shots} shots)${r.factor < 1 ? ", so that's counted" : ''}.`
}

/** How one club goes from each lie you've hit it from at least `least` times. */
export function byLie(shots: Shot[], club: Club, least = 3): { lie: BallLie; shots: number; middle: number }[] {
  const groups = new Map<BallLie, number[]>()
  for (const s of shotsWith(shots, club)) {
    if (!s.lie || s.excluded || weakGps(s) || !honest(s)) continue
    const r = measureShot(s)
    if (r) groups.set(s.lie, [...(groups.get(s.lie) ?? []), r.stock])
  }
  return [...groups].filter(([, ys]) => ys.length >= least).map(([lie, ys]) => ({ lie, shots: ys.length, middle: middleOf(ys) }))
}

/** Clubs whose own numbers say to be careful, or that have changed: the reason, in plain words. */
export function clubsToWatch(shots: Shot[], bag: Club[], stats: ClubStats[], fmt: (yards: number) => string): { club: Club; why: string }[] {
  return bag
    .filter((c) => c.enabled && c.carry > 0)
    .sort((a, b) => b.carry - a.carry)
    .flatMap((club) => {
      const p = realWorld(shots, club, statsForClub(stats, club))
      if (p && isRisky(p)) return [{ club, why: `${p.mishits} of your last ${p.shots} were mishits` }]
      const t = recentTrend(shots, club, bag)
      return t ? [{ club, why: `going ${fmt(Math.abs(t.yards))} ${t.yards > 0 ? 'longer' : 'shorter'} lately` }] : []
    })
}

/** Clean shots in the "lately" group, and at least as many before it. */
const RECENT = 10

/**
 * Is the club going farther or shorter than it used to? Your last 10 clean
 * shots against the ones before, when there are 10 of each and the change is
 * clearly bigger than the scatter.
 */
export function recentTrend(shots: Shot[], club: Club, bag: Club[]): { yards: number; recent: number; before: number } | undefined {
  const good = clubStats(shotsWith(shots, club), bag)[0]?.counted
  if (!good || good.length < RECENT * 2) return undefined
  const newest = good.slice().sort((a, b) => b.shot.at - a.shot.at).map((r) => r.stock)
  const [now, before] = [newest.slice(0, RECENT), newest.slice(RECENT)]
  const yards = Math.round(middleOf(now) - middleOf(before))
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  const variance = (xs: number[]) => xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / (xs.length - 1)
  const noise = 2 * Math.sqrt(variance(now) / now.length + variance(before) / before.length)
  return Math.abs(yards) >= 5 && Math.abs(yards) > noise ? { yards, recent: middleOf(now), before: middleOf(before) } : undefined
}
