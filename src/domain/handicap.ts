import type { Course, Hole, HoleScore, PastRound, Round, TeeRating } from './types'

/**
 * A Handicap Index worked out the way the World Handicap System does it
 * (USGA Rules of Handicapping, 2024 revision): Score Differentials from
 * Net Double Bogey adjusted scores, the best 8 of the last 20, the
 * low-score caps and exceptional-score reductions, and 9-hole scores
 * turned into 18-hole ones with the expected score for the other nine.
 * It's an estimate for the caddy, not an official index.
 */

export const MAX_INDEX = 54

/** Rounds to one decimal, halves up (-1.55 becomes -1.5), as Rule 5.1 does. */
export const tenth = (n: number) => Math.round(n * 10) / 10 + 0

/** Ratings for the nines a round was played on, added up the WHS way. */
export function roundRating(course: Course | undefined, round: Pick<Round, 'nineOrder' | 'tee' | 'card'>): (TeeRating & { par: number }) | undefined {
  if (!course) return undefined
  const nines = round.nineOrder.map((n) => course.nines[n])
  const ok = (r: TeeRating | undefined): r is TeeRating => Boolean(r && r.rating >= 25 && r.rating <= 45 && r.slope >= 55 && r.slope <= 155)
  const own = (n: (typeof nines)[number]) => (n?.ratings && Object.hasOwn(n.ratings, round.tee) ? n.ratings[round.tee] : undefined)
  // A round from before the course's card changed keeps the ratings it was played on.
  const found = nines.map((n, i) => round.card?.ratings?.[i] ?? own(n))
  const rs = found.filter(ok)
  if (!nines.length || nines.some((n) => !n) || rs.length < nines.length) return undefined
  const cardPar = round.card?.holes.reduce((a, h) => a + h.par, 0)
  return {
    // Two nines add to the 18-hole rating, to one decimal. A nine alone keeps its
    // solved value (Star Hill's can end in .05) so it pairs back up exactly.
    rating: rs.length > 1 ? tenth(rs.reduce((a, r) => a + r.rating, 0)) : rs[0].rating,
    // An 18 made of two nines takes the average of their slopes.
    slope: Math.round(rs.reduce((a, r) => a + r.slope, 0) / rs.length),
    par: cardPar ?? nines.reduce((a, n) => a + n.holes.reduce((b, h) => b + h.par, 0), 0),
  }
}

/** Course Handicap: strokes you get on these tees. For nine holes, half the index rounded to a tenth first (Rule 6.1b). */
export function courseHandicap(index: number, r: TeeRating & { par: number }, holes: 9 | 18): number {
  const idx = holes === 9 ? tenth(index / 2) : index
  return Math.round(idx * (r.slope / 113) + (r.rating - r.par))
}

/**
 * How many strokes you get on each hole, by its stroke index. At a
 * 27-hole club two nines can share odd or even indexes, so holes are
 * ranked by index and ties go in playing order.
 */
export function strokesPerHole(holes: Hole[], ch: number): number[] {
  const n = holes.length
  const order = holes.map((h, i) => ({ i, k: h.handicap ?? 99 })).sort((a, b) => a.k - b.k || a.i - b.i)
  const out = new Array<number>(n).fill(0)
  if (ch >= 0) {
    order.forEach(({ i }, rank) => (out[i] = Math.floor(ch / n) + (rank < ch % n ? 1 : 0)))
  } else {
    // A plus handicap gives strokes back, starting on the easiest holes.
    order.slice().reverse().forEach(({ i }, rank) => (out[i] = rank < -ch ? -1 : 0))
  }
  return out
}

export interface AdjustedScore {
  /** Adjusted gross score, with unplayed holes as net par. */
  ags: number
  played: number
}

/**
 * Net Double Bogey: no hole counts for more than par + 2 + your strokes on
 * it. Before you have an index, the limit is par + 5. A hole you didn't
 * play counts as net par.
 */
export function adjustedGross(holes: Hole[], scores: HoleScore[], ch: number | undefined): AdjustedScore {
  const strokes = ch === undefined ? undefined : strokesPerHole(holes, ch)
  let ags = 0
  let played = 0
  holes.forEach((h, i) => {
    const s = scores[i]?.strokes
    const extra = strokes?.[i] ?? 0
    if (s) {
      played++
      ags += Math.min(s, strokes ? h.par + 2 + extra : h.par + 5)
    } else {
      ags += h.par + extra
    }
  })
  return { ags, played }
}

const rawDifferential = (ags: number, r: TeeRating) => (113 / r.slope) * (ags - r.rating)

export function differential(ags: number, r: TeeRating): number {
  return tenth(rawDifferential(ags, r))
}

/** The other nine you didn't play, at your usual standard (2024 WHS). */
export const expectedNineDifferential = (index: number) => tenth(expectedDifferential(index, 9))

/**
 * What your index says holes you didn't play would have added. The rules
 * don't print the numbers: these fit the USGA's nine-hole example, and
 * other hole counts take their share of nine.
 */
export const expectedDifferential = (index: number, holes: number) => ((index * 0.52 + 1.2) * holes) / 9

/**
 * 10 to 17 holes as an 18-hole differential (2024 WHS, Rule 3.2b): the holes
 * played against their part of the rating, plus the expected score for the
 * rest. Clubs use a rating for each hole, which isn't public, so the
 * course's difference from par is spread evenly over its holes.
 */
export function partialDifferential(holes: Hole[], scores: HoleScore[], r: TeeRating & { par: number }, index: number): { ags: number; differential: number } {
  const extra = strokesPerHole(holes, courseHandicap(index, r, 18))
  const over = (r.rating - r.par) / holes.length
  let ags = 0
  let rating = 0
  let left = 0
  holes.forEach((h, i) => {
    const s = scores[i]?.strokes
    if (!s) return void left++
    ags += Math.min(s, h.par + 2 + extra[i])
    rating += h.par + over
  })
  return { ags, differential: tenth(rawDifferential(ags, { rating, slope: r.slope }) + expectedDifferential(index, left)) }
}

/** How many of the most recent 20 count, and any adjustment, by number of scores. */
function countingRule(n: number): { use: number; adjust: number } | undefined {
  if (n < 3) return undefined
  if (n === 3) return { use: 1, adjust: -2 }
  if (n === 4) return { use: 1, adjust: -1 }
  if (n === 5) return { use: 1, adjust: 0 }
  if (n === 6) return { use: 2, adjust: -1 }
  if (n <= 8) return { use: 2, adjust: 0 }
  if (n <= 11) return { use: 3, adjust: 0 }
  if (n <= 14) return { use: 4, adjust: 0 }
  if (n <= 16) return { use: 5, adjust: 0 }
  if (n <= 18) return { use: 6, adjust: 0 }
  if (n === 19) return { use: 7, adjust: 0 }
  return { use: 8, adjust: 0 }
}

/** One score that counts toward the index, already as an 18-hole differential. */
export interface ScoreRecord {
  id: string
  at: number
  /** An 18-hole differential already worked out (an imported round). */
  differential?: number
  /** Or the round itself, worked out here with the index it was played on. */
  round?: { holes: Hole[]; scores: HoleScore[]; rating: TeeRating & { par: number }; nines?: ((TeeRating & { par: number }) | undefined)[] }
  source: 'app' | PastRound['source']
  label: string
}

export interface ScoreLine {
  id: string
  at: number
  label: string
  source: 'app' | PastRound['source']
  /** 9 for a nine with the expected other nine added; 18 for 18 holes or two nines paired. */
  holes: 9 | 18
  /** Adjusted gross score, where the holes are known. */
  ags?: number
  /** Holes played, when an 18 was cut short and the rest is the expected score. */
  played?: number
  /** The 18-hole differential, after any exceptional-score reduction. */
  differential: number
  /** One of the best 8 of the last 20 that make up the index. */
  counts: boolean
}

export interface HandicapResult {
  index?: number
  /** Lines for the last 20 scores, newest first. */
  recent: ScoreLine[]
  scores: number
  /** Index after each score, oldest first, for a trend. */
  history: { at: number; index: number }[]
  /** A nine played before there was an index, waiting for another nine to pair with. */
  ninesWaiting: number
  /** Rounds with too few holes for the rules: nine have to be finished. */
  tooShort: number
}

const DAY = 24 * 60 * 60 * 1000

/** Works through every score in date order, as a handicap service would. */
export function handicapIndex(records: ScoreRecord[]): HandicapResult {
  const sorted = records.slice().sort((a, b) => a.at - b.at)
  const lines: (ScoreLine & { esr: number })[] = []
  const history: { at: number; index: number; established: boolean }[] = []
  let index: number | undefined
  // A nine played before there's an index waits for another nine to make an 18.
  let pending: { id: string; at: number; label: string; source: ScoreRecord['source']; ags: number; rating: TeeRating & { par: number } } | undefined

  let tooShort = 0

  const post = (line: Omit<ScoreLine, 'counts'>, at: number) => {
    // An exceptional score (7 or more below your index) lowers the last 20 by 1 or 2.
    const before = index
    lines.push({ ...line, counts: false, esr: 0 })
    if (before !== undefined) {
      const below = before - line.differential
      const cut = below >= 10 ? 2 : below >= 7 ? 1 : 0
      if (cut) lines.slice(-20).forEach((l) => (l.esr += cut))
    }

    const last20 = lines.slice(-20)
    const rule = countingRule(last20.length)
    if (!rule) return
    const best = last20
      .map((l) => l.differential - l.esr)
      .sort((x, y) => x - y)
      .slice(0, rule.use)
    let raw = best.reduce((x, y) => x + y, 0) / best.length + rule.adjust

    // Caps: once 20 scores are in, the index can't climb more than 3.0 over
    // its low point of the last year without slowing, or 5.0 at all.
    const established = lines.length >= 20
    if (established) {
      let low = Infinity
      for (const h of history) if (h.established && h.at >= at - 365 * DAY && h.at <= at && h.index < low) low = h.index
      if (low !== Infinity) {
        if (raw - low > 3) raw = low + 3 + (raw - low - 3) / 2
        raw = Math.min(raw, low + 5)
      }
    }
    index = Math.min(MAX_INDEX, tenth(raw))
    history.push({ at, index, established })
  }

  for (const rec of sorted) {
    // A nine that was waiting, now that there's an index: add the expected other nine.
    if (pending && index !== undefined) {
      const p = pending
      pending = undefined
      post({ id: p.id, at: p.at, label: p.label, source: p.source, holes: 9, ags: p.ags, differential: tenth(rawDifferential(p.ags, p.rating) + expectedDifferential(index, 9)) }, p.at)
    }
    if (rec.differential !== undefined) {
      post({ id: rec.id, at: rec.at, label: rec.label, source: rec.source, holes: 18, differential: rec.differential }, rec.at)
      continue
    }
    if (!rec.round) continue
    let { holes: card, scores, rating } = rec.round
    const has = (from: number, to: number) => card.slice(from, to).every((_, i) => scores[from + i]?.strokes)
    if (!has(0, card.length)) {
      // Since 2024 a score needs nine finished holes that have a rating.
      const k = card.length > 9 ? [0, 1].find((x) => has(x * 9, x * 9 + 9) && rec.round!.nines?.[x]) : undefined
      const played = card.filter((_, i) => scores[i]?.strokes).length
      if (k === undefined) {
        tooShort++
        continue
      }
      if (played > 9 && index !== undefined) {
        const part = partialDifferential(card, scores, rating, index)
        post({ id: rec.id, at: rec.at, label: rec.label, source: rec.source, holes: 18, played, ...part }, rec.at)
        continue
      }
      // No index yet, or just the nine: the finished nine counts by itself.
      card = card.slice(k * 9, k * 9 + 9)
      scores = scores.slice(k * 9, k * 9 + 9)
      rating = rec.round.nines![k]!
    }
    const nine = card.length <= 9
    const ch = index === undefined ? undefined : courseHandicap(index, rating, nine ? 9 : 18)
    const adj = adjustedGross(card, scores, ch)
    if (!nine) {
      post({ id: rec.id, at: rec.at, label: rec.label, source: rec.source, holes: 18, ags: adj.ags, differential: differential(adj.ags, rating) }, rec.at)
    } else if (index !== undefined) {
      post({ id: rec.id, at: rec.at, label: rec.label, source: rec.source, holes: 9, ags: adj.ags, differential: tenth(rawDifferential(adj.ags, rating) + expectedDifferential(index, 9)) }, rec.at)
    } else if (!pending) {
      pending = { id: rec.id, at: rec.at, label: rec.label, source: rec.source, ags: adj.ags, rating }
    } else {
      // Two nines make one 18: scores and ratings add, slopes average.
      const p = pending
      pending = undefined
      const both = { rating: tenth(p.rating.rating + rating.rating), slope: Math.round((p.rating.slope + rating.slope) / 2) }
      post({ id: rec.id, at: rec.at, label: `${p.label} + ${rec.label}`, source: rec.source, holes: 18, ags: p.ags + adj.ags, differential: differential(p.ags + adj.ags, both) }, rec.at)
    }
  }
  if (pending && index !== undefined) {
    const p = pending
    pending = undefined
    post({ id: p.id, at: p.at, label: p.label, source: p.source, holes: 9, ags: p.ags, differential: tenth(rawDifferential(p.ags, p.rating) + expectedDifferential(index, 9)) }, p.at)
  }

  const last20 = lines.slice(-20)
  const rule = countingRule(last20.length)
  if (rule) {
    const ranked = last20.slice().sort((a, b) => a.differential - a.esr - (b.differential - b.esr))
    ranked.slice(0, rule.use).forEach((l) => (l.counts = true))
  }
  return {
    index,
    recent: last20
      .map(({ esr, ...l }) => ({ ...l, differential: tenth(l.differential - esr) }))
      .reverse(),
    scores: lines.length,
    history: history.map(({ at, index }) => ({ at, index })),
    ninesWaiting: pending ? 1 : 0,
    tooShort,
  }
}

/**
 * The highest 18-hole score on these tees that would lower the index, or
 * nothing if no sensible score would. Treats the gross score as the adjusted
 * score: net double bogey only trims scores well above this target.
 */
export function scoreToLower(records: ScoreRecord[], rating: TeeRating & { par: number }, at: number): number | undefined {
  const now = handicapIndex(records).index
  if (now === undefined) return undefined
  const lowers = (gross: number) => {
    const next = handicapIndex([...records, { id: 'next', at, source: 'app', label: '', differential: differential(gross, rating) }]).index
    return next !== undefined && next < now
  }
  // A higher score never helps more, so search for the edge.
  let lo = rating.par - 15
  let hi = rating.par + 50
  if (!lowers(lo) || lowers(hi)) return undefined
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (lowers(mid)) lo = mid
    else hi = mid
  }
  return lo
}
