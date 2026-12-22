import { courseHandicap, roundRating } from '../domain/handicap'
import { roundHoles, totals } from '../domain/scoring'
import type { Point } from '../domain/trends'
import type { Course, PastRound } from '../domain/types'
import type { AppData } from './data'
import { parsAreReal } from './courseLibrary'
import { asRound, countedHistory, knownRounds, pastPutts } from './imported'

/** One finished round, from the app or from 18Birdies, in one shape for the Stats page. */
export interface RoundStat {
  id: string
  at: number
  source: 'app' | '18birdies'
  courseName: string
  holes: number
  /** Every hole has a score. */
  complete: boolean
  strokes: number
  toPar?: number
  putts?: number
  fairwaysHit?: number
  fairwayChances?: number
  greensHit?: number
  greenChances?: number
}

/** Over or under par for an imported round: the card's pars once they're known, 18Birdies' own figure until then. */
export function pastToPar(d: AppData, h: PastRound): number | undefined {
  const r = asRound(d, h)
  const course = r && d.courses.find((c) => c.id === r.courseId)
  const t = r && parsAreReal(r, course) ? totals(roundHoles(r, course), r.scores) : undefined
  return t?.holesPlayed ? t.strokes - t.parPlayed : h.toPar
}

/** Every finished round, oldest first. */
export function allRounds(d: AppData): RoundStat[] {
  const out: RoundStat[] = []
  for (const r of d.rounds) {
    if (!r.finishedAt) continue
    const course = d.courses.find((c) => c.id === r.courseId)
    const holes = roundHoles(r, course)
    if (!holes.length) continue
    const t = totals(holes, r.scores)
    // Stand-in pars can't say how far over par it was, or which greens were hit.
    const real = Boolean(r.card || !course?.parsUnchecked)
    const puttsIn = holes.every((_, i) => r.scores[i]?.putts !== undefined)
    out.push({
      id: r.id,
      at: r.startedAt,
      source: 'app',
      courseName: r.courseName,
      holes: holes.length,
      complete: t.holesPlayed === holes.length,
      strokes: t.strokes,
      toPar: real && t.holesPlayed ? t.strokes - t.parPlayed : undefined,
      putts: puttsIn ? t.putts : undefined,
      fairwaysHit: t.fairwayChances ? t.fairwaysHit : undefined,
      fairwayChances: t.fairwayChances || undefined,
      greensHit: real && t.girChances ? t.greensInReg : undefined,
      greenChances: (real && t.girChances) || undefined,
    })
  }
  // A round kept in both apps counts once, the app's own copy, as for the
  // handicap.
  for (const h of countedHistory(d)) {
    const putts = pastPutts(h)
    const played = h.holeStrokes.filter((x) => x).length
    out.push({
      id: h.id,
      at: h.at,
      source: '18birdies',
      courseName: h.courseName,
      holes: h.holeStrokes.length,
      complete: played === h.holeStrokes.length,
      strokes: h.strokes,
      toPar: pastToPar(d, h),
      // 18Birdies sometimes saved putts for only part of a round: a full
      // round under 18 putts can't be right.
      putts: putts !== undefined && (h.holeStrokes.length < 18 || putts >= 18) ? putts : undefined,
      fairwaysHit: h.fairways?.tracked ? h.fairways.hit : undefined,
      fairwayChances: h.fairways?.tracked || undefined,
      greensHit: h.greens?.tracked ? h.greens.hit : undefined,
      greenChances: h.greens?.tracked || undefined,
    })
  }
  return out.sort((a, b) => a.at - b.at)
}

/** Full 18-hole rounds only: the ones scores can be compared on. */
export const full18 = (rs: RoundStat[]) => rs.filter((r) => r.holes === 18 && r.complete && r.strokes > 0)

export const scorePoints = (rs: RoundStat[]): Point[] => full18(rs).map((r) => ({ at: r.at, value: r.strokes, note: r.courseName }))
/** Complete nine-hole rounds, kept apart from 18s. */
export const ninePoints = (rs: RoundStat[]): Point[] =>
  rs.filter((r) => r.holes === 9 && r.complete && r.strokes > 0).map((r) => ({ at: r.at, value: r.strokes, note: r.courseName }))
/** Strokes over par for full 18s: fairer than strokes across courses with different pars. */
export const toParPoints = (rs: RoundStat[]): Point[] =>
  full18(rs).filter((r) => r.toPar !== undefined).map((r) => ({ at: r.at, value: r.toPar! }))
const pct = (hit: number, of: number) => Math.min(100, Math.max(0, Math.round((hit / of) * 100)))
export const puttPoints = (rs: RoundStat[]): Point[] =>
  full18(rs).filter((r) => r.putts !== undefined).map((r) => ({ at: r.at, value: r.putts! }))
export const fairwayPoints = (rs: RoundStat[]): Point[] =>
  rs.filter((r) => r.fairwayChances && r.fairwayChances >= 5).map((r) => ({ at: r.at, value: pct(r.fairwaysHit!, r.fairwayChances!) }))
export const greenPoints = (rs: RoundStat[]): Point[] =>
  rs.filter((r) => r.greenChances && r.greenChances >= 9).map((r) => ({ at: r.at, value: pct(r.greensHit!, r.greenChances!) }))

export interface StrokesRow {
  label: string
  holes: 9 | 18
  /** Strokes by tee name; missing where that tee has no rating. */
  strokes: Record<string, number | undefined>
}

/**
 * Course Handicap on every 18 (each pair of nines once) and every nine, for
 * each tee: what you'd look up on the first tee.
 */
export function strokesTable(course: Course, index: number): StrokesRow[] {
  // A damaged save could hold hundreds of nines or tees; a real course has a few.
  const n = Math.min(course.nines.length, 8)
  const tees = course.tees.slice(0, 8)
  const combos: number[][] = []
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) combos.push([i, j])
  if (n === 1) combos.push([0, 0])
  for (let i = 0; i < n; i++) combos.push([i])
  return combos.map((order) => {
    const holes = order.length === 1 ? 9 : 18
    const strokes: Record<string, number | undefined> = {}
    for (const tee of tees) {
      const r = roundRating(course, { nineOrder: order, tee })
      strokes[tee] = r ? courseHandicap(index, r, holes) : undefined
    }
    const label = order.length === 1 ? `${course.nines[order[0]].name} (9 holes)` : order[0] === order[1] ? `${course.nines[0].name} twice` : order.map((o) => course.nines[o].name).join(' + ')
    return { label, holes, strokes }
  })
}

export interface HoleAverage {
  number: number
  par: number
  /** Stroke index from the card: 1 is the hardest. */
  handicap?: number
  played: number
  average?: number
  toPar?: number
  best?: number
  /** Share of times at par or better, 0-100. */
  parOrBetter?: number
  /** Share of times at double bogey or worse, 0-100. */
  doubles?: number
}

export interface NineAverage {
  index: number
  name: string
  par: number
  /** Times all nine holes were scored. */
  rounds: number
  average?: number
  best?: number
  holes: HoleAverage[]
}

const tenth = (v: number) => Math.round(v * 10) / 10

/**
 * How each nine and each hole of a course has gone, in app rounds and
 * imported ones whose nines you've filled in.
 */
export function courseAverages(d: AppData, courseId: string): NineAverage[] {
  const course = d.courses.find((c) => c.id === courseId)
  if (!course) return []
  const scores = course.nines.map((n) => n.holes.map(() => [] as { s: number; par: number }[]))
  const totals = course.nines.map(() => [] as number[])
  for (const r of knownRounds(d)) {
    if (r.courseId !== courseId) continue
    r.nineOrder.forEach((n, k) => {
      const nine = course.nines[n]
      if (!nine) return
      const card = roundHoles(r, course)
      const got = nine.holes.map((_, h) => r.scores[k * 9 + h]?.strokes)
      got.forEach((s, h) => {
        if (s && s > 0) scores[n][h].push({ s, par: card[k * 9 + h]?.par ?? nine.holes[h].par })
      })
      if (got.every((s) => s && s > 0)) totals[n].push(got.reduce((a: number, s) => a + s!, 0))
    })
  }
  return course.nines.map((nine, n) => ({
    index: n,
    name: nine.name,
    par: nine.holes.reduce((a, h) => a + h.par, 0),
    rounds: totals[n].length,
    average: totals[n].length ? tenth(totals[n].reduce((a, v) => a + v, 0) / totals[n].length) : undefined,
    best: totals[n].length ? Math.min(...totals[n]) : undefined,
    holes: nine.holes.map((hole, h) => {
      const played = scores[n][h]
      const s = played.map((x) => x.s)
      // Each round against the par it was played to.
      const share = (over: (toPar: number) => boolean) => Math.round((played.filter((x) => over(x.s - x.par)).length / s.length) * 100)
      const average = s.length ? tenth(s.reduce((a, v) => a + v, 0) / s.length) : undefined
      return {
        number: hole.number,
        par: hole.par,
        handicap: hole.handicap,
        played: s.length,
        average,
        toPar: average !== undefined ? tenth(played.reduce((a, x) => a + x.s - x.par, 0) / s.length) : undefined,
        best: s.length ? Math.min(...s) : undefined,
        parOrBetter: s.length ? share((v) => v <= 0) : undefined,
        doubles: s.length ? share((v) => v >= 2) : undefined,
      }
    }),
  }))
}

/**
 * Fairways or greens over the last n rounds as total hits over total
 * chances, so a nine or a half-tracked round doesn't count as much as a full 18.
 */
export function rollingRate(rs: RoundStat[], kind: 'fairways' | 'greens', n: number): Point[] {
  const min = kind === 'fairways' ? 5 : 9
  const rows = rs
    .map((r) => (kind === 'fairways' ? { at: r.at, hit: r.fairwaysHit, of: r.fairwayChances } : { at: r.at, hit: r.greensHit, of: r.greenChances }))
    .filter((r): r is { at: number; hit: number; of: number } => r.hit !== undefined && r.of !== undefined && r.of >= min)
    .sort((a, b) => a.at - b.at)
  return rows.slice(n - 1).map((r, i) => {
    const win = rows.slice(i, i + n)
    return { at: r.at, value: pct(win.reduce((a, w) => a + w.hit, 0), win.reduce((a, w) => a + w.of, 0)) }
  })
}
