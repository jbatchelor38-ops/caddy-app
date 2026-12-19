import { bearingBetween, metersBetween, METERS_PER_YARD } from '../geo/geo'
import type { Club, HoleScore, MissCounts, PastRound, Shot } from './types'

/**
 * The caddy's memory: what your shots and rounds say about your game.
 * Everything here is worked out on the phone from your own data.
 */

/** Fewer shots than this with a club and the caddy doesn't trust the pattern yet. */
export const MIN_SHOTS = 5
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

const isWood = (name: string) => /^(driver|\d+w)$/.test(clubCode(name))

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

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const median = (xs: number[]) => {
  const s = xs.slice().sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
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
  /** Typical distance either side of the average (one standard deviation). */
  distanceSpread: number
  /** Shots with an aim point, for left/right. */
  aimed: number
  /** Average yards right (+) or left (−) of where you aimed. */
  lateral?: number
  lateralSpread?: number
  /** Average yards past (+) or short (−) of where you aimed. */
  depth?: number
}

/**
 * Distance and miss pattern for each club. Shots marked as mishits are left
 * out, and so is anything far from the club's usual distance (a topped
 * drive, a punch out from the trees), which would drag the average down.
 */
export function clubStats(shots: Shot[]): ClubStats[] {
  const groups = new Map<string, { name: string; results: ShotResult[]; logged: number }>()
  for (const s of shots) {
    const code = clubCode(s.clubName)
    if (code === 'putter') continue
    const g = groups.get(code) ?? { name: s.clubName, results: [], logged: 0 }
    g.logged++
    const r = s.excluded ? undefined : measureShot(s)
    if (r) g.results.push(r)
    groups.set(code, g)
  }
  const out: ClubStats[] = []
  for (const [code, g] of groups) {
    if (g.results.length === 0) {
      out.push({ code, name: g.name, count: 0, logged: g.logged, average: 0, distanceSpread: 0, aimed: 0 })
      continue
    }
    const mid = median(g.results.map((r) => r.stock))
    const near = g.results.filter((r) => r.stock >= mid * 0.75 && r.stock <= mid * 1.25)
    // Two very different shots and nothing in between: keep both rather than none.
    const kept = near.length ? near : g.results
    const stocks = kept.map((r) => r.stock)
    const aimed = kept.filter((r) => r.lateral !== undefined && r.depth !== undefined)
    const stats: ClubStats = {
      code,
      name: g.name,
      count: kept.length,
      logged: g.logged,
      average: mean(stocks),
      distanceSpread: spread(stocks),
      aimed: aimed.length,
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
  /** The distance the caddy suggests putting in your bag. */
  yards: number
  /** True for woods, where the GPS distance includes a lot of roll. */
  includesRoll: boolean
}

/**
 * Clubs whose real distance differs from the bag by 5 yards or more, with
 * enough shots to trust. Woods are left out: GPS measures where the ball
 * stopped, and a drive rolls 15 to 30 yards, so it isn't a carry number.
 */
export function distanceSuggestions(bag: Club[], stats: ClubStats[]): DistanceSuggestion[] {
  const out: DistanceSuggestion[] = []
  for (const club of bag) {
    const s = statsForClub(stats, club)
    if (!s || s.count < MIN_SHOTS || isWood(club.name)) continue
    const yards = Math.round(s.average)
    if (Math.abs(yards - club.carry) >= 5) out.push({ club, stats: s, yards, includesRoll: false })
  }
  return out
}

// --------------------------------------------------------------- tendencies

/** Fairway results from rounds played in the app and imported totals. */
export function fairwayCounts(scores: HoleScore[][], history: PastRound[]): MissCounts {
  const c: MissCounts = { hit: 0, left: 0, right: 0, short: 0, long: 0, tracked: 0 }
  for (const s of scores.flat()) {
    if (!s.fairway) continue
    c.tracked++
    c[s.fairway === 'hit' ? 'hit' : s.fairway]++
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
 * Which way you miss, when one side clearly wins: at least 8 misses, and
 * the bigger side has half as many again as the other.
 */
export function missSide(c: Pick<MissCounts, 'left' | 'right'>): Side | undefined {
  if (c.left + c.right < 8) return undefined
  if (c.right >= c.left * 1.5 && c.right - c.left >= 3) return 'right'
  if (c.left >= c.right * 1.5 && c.left - c.right >= 3) return 'left'
  return undefined
}

export function missDepth(c: Pick<MissCounts, 'short' | 'long'>): Depth | undefined {
  if (c.short + c.long < 8) return undefined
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

/** What the caddy should allow for with this club, from your shots and rounds. */
export function clubTip(stats: ClubStats | undefined, greens: MissCounts, clubName: string): ClubTip {
  const tip: ClubTip = { aimYards: 0, takeMore: false }
  if (stats && stats.aimed >= MIN_SHOTS && stats.lateral !== undefined && Math.abs(stats.lateral) >= MIN_TENDENCY_YARDS) {
    tip.aimYards = -Math.round(stats.lateral)
    tip.reason = `You miss your ${clubName} ${Math.abs(Math.round(stats.lateral))} yd ${stats.lateral > 0 ? 'right' : 'left'} on average`
  }
  const clubShort = stats && stats.aimed >= MIN_SHOTS && stats.depth !== undefined && stats.depth <= -MIN_TENDENCY_YARDS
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
      detail: `${pct(fairways[side], fwMisses)}% of your missed fairways go ${side} (${fairways[side]} ${side}, ${fairways[other]} ${other}). Aim at the ${other} side of the fairway, and favour the ${other} side of trouble.`,
    })
  }
  const depth = missDepth(greens)
  if (depth) {
    const other = depth === 'short' ? 'long' : 'short'
    out.push({
      title: depth === 'short' ? 'You come up short of greens' : 'You go long on approach shots',
      detail:
        depth === 'short'
          ? `You missed short ${greens.short} times and long ${greens.long}. When you're between clubs, take the longer one. The caddy does this for you now.`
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
  for (const s of stats) {
    if (s.aimed >= MIN_SHOTS && s.lateral !== undefined && Math.abs(s.lateral) >= 6) {
      out.push({
        title: `${s.name}: ${Math.abs(Math.round(s.lateral))} yd ${s.lateral > 0 ? 'right' : 'left'}`,
        detail: `Over ${s.aimed} shots your ${s.name} finished ${Math.abs(Math.round(s.lateral))} yd ${s.lateral > 0 ? 'right' : 'left'} of where you aimed, on average. The caddy allows for it in the aim.`,
      })
    }
  }
  if (fairways.tracked >= 14) {
    out.push({ title: `Fairways: ${pct(fairways.hit, fairways.tracked)}%`, detail: `${fairways.hit} of ${fairways.tracked} fairways hit.` })
  }
  if (greens.tracked >= 18) {
    out.push({ title: `Greens in regulation: ${pct(greens.hit, greens.tracked)}%`, detail: `${greens.hit} of ${greens.tracked} greens hit in regulation.` })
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
