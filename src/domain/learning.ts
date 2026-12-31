import { bearingBetween, metersBetween, METERS_PER_YARD } from '../geo/geo'
import { isCleanLie } from './lie'
import type { Club, HoleScore, MissCounts, PastRound, Shot } from './types'

/**
 * The caddy's memory: what your shots and rounds say about your game.
 * Everything here is worked out on the phone from your own data.
 */

/** Fewer shots than this with a club and the caddy doesn't trust its distance yet. */
export const MIN_SHOTS = 5
/** Wedges need more: they're hit at part swings so often. */
export const MIN_WEDGE_SHOTS = 10
/** After Keep, how many more good shots before a club's number is questioned again. */
export const KEEP_NEW_SHOTS = 5
/** A left/right pattern needs this many shots with an aim point before the caddy aims for it. */
export const MIN_AIMED = 10
/** The most the caddy shifts your aim for your usual miss. */
export const MAX_MISS_AIM_YARDS = 5
/** A tendency smaller than this (yards) is just noise. */
const MIN_TENDENCY_YARDS = 4

// ---------------------------------------------------------------- club names

/**
 * A short code for a club, so "7 Iron", "7i" and "7-iron" all match, and an
 * imported 56° wedge matches your SW.
 */
export function clubCode(name: string): string {
  const n = name.toLowerCase().replace(/[-_.]/g, ' ').replace(/\s+/g, ' ').trim()
  if (/putt/.test(n)) return 'putter'
  if (/driver|^1 ?w(ood)?$/.test(n)) return 'driver'
  let m = n.match(/(\d+)\s*(w|wood)\b/)
  if (m) return `${m[1]}w`
  m = n.match(/(\d+)\s*(h|hy|hyb|hybrid|r|rescue)\b/)
  if (m) return `${m[1]}h`
  if (/hybrid|rescue|utility/.test(n)) return 'h'
  m = n.match(/(\d+)\s*(i|iron)\b/)
  if (m) return `${m[1]}i`
  if (/^pw?$|pitch/.test(n)) return 'pw'
  if (/^(gw?|aw?|uw?)$|gap|approach|utility wedge/.test(n)) return 'gw'
  if (/^sw?$|sand/.test(n)) return 'sw'
  if (/^lw?$|lob/.test(n)) return 'lw'
  m = n.match(/(\d{2})\s*°?/)
  if (m) {
    const loft = Number(m[1])
    if (loft <= 48) return 'pw'
    if (loft <= 53) return 'gw'
    if (loft <= 57) return 'sw'
    return 'lw'
  }
  return n
}

/** The club in your bag a logged or imported club name means, if any. */
export function matchClub(name: string, bag: Club[]): Club | undefined {
  const code = clubCode(name)
  const exact = bag.find((c) => clubCode(c.name) === code)
  if (exact) return exact
  // "4 Hybrid" from another app, and one club called "Hybrid" in the bag.
  if (/^\d+h$/.test(code) || code === 'h') {
    const hybrids = bag.filter((c) => /h$/.test(clubCode(c.name)))
    if (hybrids.length === 1) return hybrids[0]
  }
  return undefined
}

export const isWedge = (name: string) => /^(pw|gw|sw|lw)$/.test(clubCode(name))

/**
 * Roughly how far a club rolls after it lands, for a mid handicap on firm
 * coastal turf. GPS measures where the ball stopped; the bag lists carry.
 * Clubs that roll a lot (woods, hybrids, long irons) aren't suggested at all.
 */
export function rollYards(name: string): number | undefined {
  const code = clubCode(name)
  if (/^(driver|\d+w|\d*h)$/.test(code)) return undefined
  const iron = code.match(/^(\d+)i$/)
  if (iron) {
    const n = Number(iron[1])
    if (n <= 5) return undefined
    return n === 6 ? 7 : 5
  }
  if (isWedge(name)) return 2
  return undefined
}

// --------------------------------------------------------------- shot maths

export interface ShotResult {
  shot: Shot
  /** How far it went, start to finish. */
  yards: number
  /** Yards right (+) or left (−) of the line to the aim point. */
  lateral?: number
  /** Yards past (+) or short of (−) the aim point, along the line. */
  depth?: number
  /** What it would have gone on a still, flat, 70° day. */
  stock: number
}

export function measureShot(shot: Shot): ShotResult | undefined {
  if (!shot.to) return undefined
  const yards = metersBetween(shot.from, shot.to) / METERS_PER_YARD
  if (!(yards > 0)) return undefined
  const result: ShotResult = { shot, yards, stock: yards }
  if (shot.aim) {
    const aimYards = shot.aimYards ?? metersBetween(shot.from, shot.aim) / METERS_PER_YARD
    const angle = ((bearingBetween(shot.from, shot.to) - bearingBetween(shot.from, shot.aim)) * Math.PI) / 180
    result.lateral = yards * Math.sin(angle)
    result.depth = yards * Math.cos(angle) - aimYards
    // A shot into a 10% headwind that went 150 would have gone 165 on a calm day.
    if (shot.playsLike && aimYards > 0) result.stock = yards * (shot.playsLike / aimYards)
  }
  return result
}

/** GPS doubt over this share of the shot, and the distance isn't worth learning from. */
const MAX_GPS_SHARE = 0.15

/** The two GPS spots were too loose to measure this shot by. Shots from before this was kept count as before. */
export function weakGps(s: Shot): boolean {
  if (!s.to || (s.fromError === undefined && s.toError === undefined)) return false
  const doubt = Math.hypot(s.fromError ?? 0, s.toError ?? 0)
  return doubt > (metersBetween(s.from, s.to) / METERS_PER_YARD) * MAX_GPS_SHARE
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const median = (xs: number[]) => {
  const s = xs.slice().sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
export const middleOf = median
const spread = (xs: number[]) => {
  if (xs.length < 2) return 0
  const m = mean(xs)
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))
}

export interface ClubStats {
  code: string
  name: string
  /** Shots counted after leaving out mishits. */
  count: number
  /** Shots logged with this club, counted or not. */
  logged: number
  /** Average distance, adjusted to a calm, flat day where the shot says how it played. */
  average: number
  /** The middle counted shot: a couple of bad ones can't drag it down. */
  middle: number
  /** Typical distance either side of the average (one standard deviation). */
  distanceSpread: number
  /** Typical range: the middle 60% of counted shots. */
  low: number
  high: number
  /** Shots left out as too far from normal. */
  dropped: number
  /** Shots with an aim point, for left/right. */
  aimed: number
  /** Average yards right (+) or left (−) of where you aimed. */
  lateral?: number
  lateralSpread?: number
  /** Average yards past (+) or short (−) of where you aimed. */
  depth?: number
  /** The counted shots themselves. */
  counted?: ShotResult[]
}

/**
 * Distance and miss pattern for each club, from clean strikes. Shots marked
 * as mishits are left out, so are shots from the rough, sand or trouble and
 * ones GPS couldn't place well, and so is anything far from the club's usual distance (a topped
 * drive, a punch out from the trees), which would drag the average down.
 */
export function clubStats(shots: Shot[], bag: Club[] = []): ClubStats[] {
  const groups = new Map<string, { name: string; results: ShotResult[]; logged: number }>()
  for (const s of shots) {
    const code = clubCode(s.clubName)
    if (code === 'putter') continue
    const g = groups.get(code) ?? { name: s.clubName, results: [], logged: 0 }
    g.logged++
    const r = s.excluded || !isCleanLie(s.lie) || weakGps(s) ? undefined : measureShot(s)
    if (r) g.results.push(r)
    groups.set(code, g)
  }
  const out: ClubStats[] = []
  for (const [code, g] of groups) {
    if (g.results.length === 0) {
      out.push({ code, name: g.name, count: 0, logged: g.logged, average: 0, middle: 0, distanceSpread: 0, low: 0, high: 0, dropped: 0, aimed: 0 })
      continue
    }
    // Judge "normal" against the bag's number when there is one: with lots of
    // chips logged, the middle shot would be a chip and every full swing
    // would look like a mishit.
    const bagClub = matchClub(g.name, bag)
    const mid = bagClub && bagClub.carry > 0 ? bagClub.carry : median(g.results.map((r) => r.stock))
    const near = g.results.filter((r) => r.stock >= mid * 0.75 && r.stock <= mid * 1.3)
    // Two very different shots and nothing in between: keep both rather than none.
    const kept = near.length ? near : g.results
    const stocks = kept.map((r) => r.stock)
    const aimed = kept.filter((r) => r.lateral !== undefined && r.depth !== undefined)
    const sorted = stocks.slice().sort((a, b) => a - b)
    const stats: ClubStats = {
      code,
      name: g.name,
      count: kept.length,
      logged: g.logged,
      average: mean(stocks),
      middle: median(stocks),
      distanceSpread: spread(stocks),
      low: sorted[Math.floor(sorted.length * 0.2)],
      high: sorted[Math.ceil(sorted.length * 0.8) - 1],
      dropped: g.results.length - kept.length,
      aimed: aimed.length,
      counted: kept,
    }
    if (aimed.length) {
      const lat = aimed.map((r) => r.lateral!)
      stats.lateral = mean(lat)
      stats.lateralSpread = spread(lat)
      stats.depth = mean(aimed.map((r) => r.depth!))
    }
    out.push(stats)
  }
  return out.sort((a, b) => b.average - a.average)
}

export function statsForClub(all: ClubStats[], club: Club | undefined): ClubStats | undefined {
  if (!club) return undefined
  const code = clubCode(club.name)
  return all.find((s) => s.code === code) ?? all.find((s) => s.code !== 'putter' && matchClub(s.name, [club]))
}

export interface DistanceSuggestion {
  club: Club
  stats: ClubStats
  /** The carry the caddy suggests putting in your bag. */
  yards: number
  /** Yards taken off the GPS distance for roll. */
  roll: number
}

/**
 * Clubs whose real carry differs from the bag by 5 yards or more, with
 * enough shots to trust. It goes by the middle shot, not the average, so a
 * couple of chunked shots can't drag it down. GPS measures where the ball
 * stopped, so a little is taken off for roll. Woods, hybrids and long irons
 * roll too much for that to be reliable and are never suggested, and a
 * change is capped at 20% so a run of half swings can't wreck the bag.
 * No single day can cause a suggestion: with any one day taken away, the
 * rest still have to say the same thing. Only the newest shots are judged,
 * so an old swing doesn't outvote this year's.
 * A club where you tapped Keep stays quiet until KEEP_NEW_SHOTS more good
 * shots come in, or you change its number.
 */
export function distanceSuggestions(bag: Club[], stats: ClubStats[]): DistanceSuggestion[] {
  const out: DistanceSuggestion[] = []
  for (const club of bag) {
    const s = statsForClub(stats, club)
    const roll = rollYards(club.name)
    const need = isWedge(club.name) ? MIN_WEDGE_SHOTS : MIN_SHOTS
    if (!s || roll === undefined || s.count < need || club.carry <= 0) continue
    if (club.kept && club.kept.carry === club.carry && s.count < club.kept.shots + KEEP_NEW_SHOTS) continue
    const newest = s.counted?.slice().sort((a, b) => b.shot.at - a.shot.at).slice(0, SUGGEST_WINDOW)
    const yards = Math.round((newest ? median(newest.map((r) => r.stock)) : s.middle) - roll)
    if (Math.abs(yards - club.carry) < 5 || Math.abs(yards - club.carry) > club.carry * 0.2) continue
    if (yards < 20 || yards > 400) continue
    if (newest && !holdsWithoutAnyDay(newest, club.carry + roll, Math.sign(yards - club.carry))) continue
    out.push({ club, stats: s, yards, roll })
  }
  return out
}

/** The newest clean shots a suggestion goes by. */
const SUGGEST_WINDOW = 30
/** Left after any one day is taken away, and still this far from the bag. */
const REST_SHOTS = 3
const REST_YARDS = 3

/** Take away each day in turn: do the other shots still miss the bag's number the same way? */
function holdsWithoutAnyDay(results: ShotResult[], expected: number, sign: number): boolean {
  const day = (r: ShotResult) => r.shot.roundId ?? new Date(r.shot.at).toDateString()
  return [...new Set(results.map(day))].every((d) => {
    const rest = results.filter((r) => day(r) !== d).map((r) => r.stock)
    return rest.length >= REST_SHOTS && (median(rest) - expected) * sign >= REST_YARDS
  })
}

// --------------------------------------------------------------- tendencies

/** Fairway results from rounds played in the app and imported totals. */
export function fairwayCounts(scores: HoleScore[][], history: PastRound[]): MissCounts {
  const c: MissCounts = { hit: 0, left: 0, right: 0, short: 0, long: 0, tracked: 0 }
  const valid = ['hit', 'left', 'right', 'short', 'long'] as const
  for (const s of scores.flat()) {
    const f = valid.find((v) => v === s.fairway)
    if (!f) continue
    c.tracked++
    c[f]++
  }
  for (const r of history) add(c, r.fairways)
  return c
}

export function greenCounts(history: PastRound[]): MissCounts {
  const c: MissCounts = { hit: 0, left: 0, right: 0, short: 0, long: 0, tracked: 0 }
  for (const r of history) add(c, r.greens)
  return c
}

function add(c: MissCounts, m: MissCounts | undefined) {
  if (!m) return
  c.hit += m.hit
  c.left += m.left
  c.right += m.right
  c.short += m.short
  c.long += m.long
  c.tracked += m.tracked
}

export type Side = 'left' | 'right'
export type Depth = 'short' | 'long'

/**
 * Which way you miss, when one side clearly wins: at least 20 misses, and
 * the bigger side has half as many again as the other.
 */
export function missSide(c: Pick<MissCounts, 'left' | 'right'>): Side | undefined {
  if (c.left + c.right < 20) return undefined
  if (c.right >= c.left * 1.5 && c.right - c.left >= 3) return 'right'
  if (c.left >= c.right * 1.5 && c.left - c.right >= 3) return 'left'
  return undefined
}

export function missDepth(c: Pick<MissCounts, 'short' | 'long'>): Depth | undefined {
  if (c.short + c.long < 12) return undefined
  if (c.short >= c.long * 1.5 && c.short - c.long >= 3) return 'short'
  if (c.long >= c.short * 1.5 && c.long - c.short >= 3) return 'long'
  return undefined
}

export interface ClubTip {
  /** Yards to aim right (+) or left (−) to allow for your usual miss. */
  aimYards: number
  /** e.g. "You miss your 7 Iron 6 yd right on average". */
  reason?: string
  /** True when you tend to come up short with this club or into greens. */
  takeMore: boolean
}

/**
 * A left/right pattern that's real, not noise: enough shots, and an average
 * miss clearly bigger than the scatter (more than two standard errors).
 */
export function realLateral(stats: ClubStats | undefined): number | undefined {
  if (!stats || stats.aimed < MIN_AIMED || stats.lateral === undefined || stats.lateralSpread === undefined) return undefined
  if (Math.abs(stats.lateral) < MIN_TENDENCY_YARDS) return undefined
  if (Math.abs(stats.lateral) <= (2 * stats.lateralSpread) / Math.sqrt(stats.aimed)) return undefined
  return stats.lateral
}

/** What the caddy should allow for with this club, from your shots and rounds. */
export function clubTip(stats: ClubStats | undefined, greens: MissCounts, clubName: string): ClubTip {
  const tip: ClubTip = { aimYards: 0, takeMore: false }
  const lat = realLateral(stats)
  if (lat !== undefined) {
    // Shift the aim a little toward the fat side, never the whole miss:
    // a wide scatter still has to fit on the green.
    tip.aimYards = -Math.sign(lat) * Math.min(MAX_MISS_AIM_YARDS, Math.round(Math.abs(lat)))
    tip.reason = `You miss your ${clubName} ${Math.abs(Math.round(lat))} yd ${lat > 0 ? 'right' : 'left'} on average`
  }
  const clubShort = stats && stats.aimed >= MIN_AIMED && stats.depth !== undefined && stats.depth <= -MIN_TENDENCY_YARDS
  tip.takeMore = Boolean(clubShort) || missDepth(greens) === 'short'
  return tip
}

export interface Insight {
  title: string
  detail: string
}

const pct = (n: number, of: number) => Math.round((n / of) * 100)

/** The caddy's read on your game, in plain words, strongest first. */
export function insights(fairways: MissCounts, greens: MissCounts, stats: ClubStats[]): Insight[] {
  const out: Insight[] = []
  const fwMisses = fairways.left + fairways.right
  const side = missSide(fairways)
  if (side && fairways.tracked) {
    const other = side === 'left' ? 'right' : 'left'
    out.push({
      title: `Off the tee you miss ${side}`,
      detail: `${pct(fairways[side], fwMisses)}% of your missed fairways go ${side} (${fairways[side]} ${side}, ${fairways[other]} ${other}). Aim down the ${other} side of the fairway, and keep trouble on the ${side} out of play.`,
    })
  }
  const depth = missDepth(greens)
  if (depth) {
    const other = depth === 'short' ? 'long' : 'short'
    out.push({
      title: depth === 'short' ? 'You miss greens short more than long' : 'You miss greens long more than short',
      detail:
        depth === 'short'
          ? `You missed short ${greens.short} times and long ${greens.long}. When you're between clubs, take the longer one. The caddy does this for you, except downwind or downhill.`
          : `You missed long ${greens.long} times and short ${greens[other]}. When you're between clubs, take the shorter one.`,
    })
  }
  const greenSide = missSide(greens)
  if (greenSide) {
    out.push({
      title: `Approach shots miss ${greenSide}`,
      detail: `${greens[greenSide]} of your missed greens were ${greenSide}, ${greens[greenSide === 'left' ? 'right' : 'left']} the other way. Aim a little ${greenSide === 'left' ? 'right' : 'left'} of the flag, toward the fat side.`,
    })
  }
  if (!side && fwMisses >= 20 && fairways.tracked) {
    out.push({
      title: 'You miss fairways both ways',
      detail: `${fairways.left} left and ${fairways.right} right. Play to the widest part of the fairway, and take less than driver where it's tight.`,
    })
  }
  for (const s of stats) {
    const lat = realLateral(s)
    if (lat !== undefined && Math.abs(lat) >= 6) {
      out.push({
        title: `${s.name}: ${Math.abs(Math.round(lat))} yd ${lat > 0 ? 'right' : 'left'}`,
        detail: `Over ${s.aimed} shots your ${s.name} finished ${Math.abs(Math.round(lat))} yd ${lat > 0 ? 'right' : 'left'} of where you aimed, on average. The caddy aims a little ${lat > 0 ? 'left' : 'right'} to allow for it.`,
      })
    }
  }
  return out
}

export interface ScoringSummary {
  rounds: number
  /** Average of your last 10 full 18-hole rounds. */
  average?: number
  best?: number
  puttsPerRound?: number
}

/** Scoring from finished 18-hole rounds (app and imported), newest first. */
export function scoring(rounds: { at: number; strokes: number; complete: boolean; putts?: number }[]): ScoringSummary {
  const full = rounds.filter((r) => r.complete && r.strokes > 0).sort((a, b) => b.at - a.at)
  const last = full.slice(0, 10)
  const putts = full.filter((r) => r.putts !== undefined).slice(0, 10)
  return {
    rounds: full.length,
    average: last.length ? Math.round(mean(last.map((r) => r.strokes)) * 10) / 10 : undefined,
    best: full.length ? Math.min(...full.map((r) => r.strokes)) : undefined,
    puttsPerRound: putts.length >= 3 ? Math.round(mean(putts.map((r) => r.putts!)) * 10) / 10 : undefined,
  }
}
