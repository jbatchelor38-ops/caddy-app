import { courseHandicap, roundRating } from '../domain/handicap'
import { roundHoles, totals } from '../domain/scoring'
import type { Point } from '../domain/trends'
import type { Course } from '../domain/types'
import type { AppData } from './data'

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

/** Every finished round, oldest first. */
export function allRounds(d: AppData): RoundStat[] {
  const out: RoundStat[] = []
  for (const r of d.rounds) {
    if (!r.finishedAt) continue
    const course = d.courses.find((c) => c.id === r.courseId)
    const holes = roundHoles(r, course)
    if (!holes.length) continue
    const t = totals(holes, r.scores)
    const puttsIn = holes.every((_, i) => r.scores[i]?.putts !== undefined)
    out.push({
      id: r.id,
      at: r.startedAt,
      source: 'app',
      courseName: r.courseName,
      holes: holes.length,
      complete: t.holesPlayed === holes.length,
      strokes: t.strokes,
      toPar: t.holesPlayed ? t.strokes - t.parPlayed : undefined,
      putts: puttsIn ? t.putts : undefined,
      fairwaysHit: t.fairwayChances ? t.fairwaysHit : undefined,
      fairwayChances: t.fairwayChances || undefined,
      greensHit: t.girChances ? t.greensInReg : undefined,
      greenChances: t.girChances || undefined,
    })
  }
  for (const h of d.history) {
    const played = h.holeStrokes.filter((x) => x !== null).length
    out.push({
      id: h.id,
      at: h.at,
      source: '18birdies',
      courseName: h.courseName,
      holes: h.holeStrokes.length,
      complete: played === h.holeStrokes.length,
      strokes: h.strokes,
      toPar: h.toPar,
      // 18Birdies sometimes saved putts for only part of a round: a full
      // round under 18 putts can't be right.
      putts: h.putts !== undefined && (h.holeStrokes.length < 18 || h.putts >= 18) ? h.putts : undefined,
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

export const scorePoints = (rs: RoundStat[]): Point[] => full18(rs).map((r) => ({ at: r.at, value: r.strokes }))
export const puttPoints = (rs: RoundStat[]): Point[] =>
  full18(rs).filter((r) => r.putts !== undefined).map((r) => ({ at: r.at, value: r.putts! }))
export const fairwayPoints = (rs: RoundStat[]): Point[] =>
  rs.filter((r) => r.fairwayChances && r.fairwayChances >= 5).map((r) => ({ at: r.at, value: Math.round((r.fairwaysHit! / r.fairwayChances!) * 100) }))
export const greenPoints = (rs: RoundStat[]): Point[] =>
  rs.filter((r) => r.greenChances && r.greenChances >= 9).map((r) => ({ at: r.at, value: Math.round((r.greensHit! / r.greenChances!) * 100) }))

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
  const n = course.nines.length
  const combos: number[][] = []
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) combos.push([i, j])
  for (let i = 0; i < n; i++) combos.push([i])
  return combos.map((order) => {
    const holes = order.length === 1 ? 9 : 18
    const strokes: Record<string, number | undefined> = {}
    for (const tee of course.tees) {
      const r = roundRating(course, { nineOrder: order, tee })
      strokes[tee] = r ? courseHandicap(index, r, holes) : undefined
    }
    return { label: order.map((o) => course.nines[o].name).join(' + '), holes, strokes }
  })
}
