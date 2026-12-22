import { courseHandicap, handicapIndex, roundRating, scoreToLower } from '../domain/handicap'
import type { HandicapResult, ScoreRecord } from '../domain/handicap'
import { isGreenInRegulation, roundHoles, upDownResult } from '../domain/scoring'
import { holeStrokesGained, shotsOnHole, summarizeSG } from '../domain/strokesGained'
import type { HoleSG, SGSummary } from '../domain/strokesGained'
import { greenMiddle, yardsBetween } from '../geo/geo'
import type { Course, Hole, HoleScore, Round, Shot } from '../domain/types'
import type { AppData } from './data'
import { asRound, countedHistory } from './imported'

export interface ShortGame {
  upDowns: number
  upDownChances: number
  /** Missed the green and still made par or better. */
  scrambles: number
  scrambleChances: number
  threePutts: number
  /** Holes with putts entered. */
  puttHoles: number
}

export interface Tracking {
  handicap: HandicapResult
  /** Finished app rounds left out because their tees have no rating. */
  unrated: number
  /** Strokes you'd get next time on the tees and nines you played last. */
  nextCourseHandicap?: { strokes: number; where: string; lowerWith?: number }
  sg: SGSummary
  short: ShortGame
}

/** One rated round, with each nine's own rating for when only one was finished. */
function record(r: Round, course: Course | undefined, rating: NonNullable<ReturnType<typeof roundRating>>, source: ScoreRecord['source']): ScoreRecord {
  const nines = r.nineOrder.map((n, i) =>
    roundRating(course, { nineOrder: [n], tee: r.tee, ...(r.card ? { card: { holes: r.card.holes.slice(i * 9, i * 9 + 9), ratings: [r.card.ratings?.[i] ?? null] } } : {}) }),
  )
  return {
    id: r.id,
    at: r.startedAt,
    source,
    label: `${r.courseName}, ${r.nineOrder.map((n) => course?.nines[n]?.name).join(' / ')} (${r.tee})`,
    round: { holes: roundHoles(r, course), scores: r.scores, rating, nines },
  }
}

/** Handicap, strokes gained and short game from everything saved on the phone. */
export function tracking(d: AppData): Tracking {
  const finished = d.rounds.filter((r) => r.finishedAt).sort((a, b) => a.startedAt - b.startedAt)
  const courseOf = (id: string) => d.courses.find((c) => c.id === id)

  // ---- Handicap
  const records: ScoreRecord[] = []
  let unrated = 0
  for (const r of finished) {
    const course = courseOf(r.courseId)
    const rating = roundRating(course, r)
    if (!rating) {
      unrated++
      continue
    }
    records.push(record(r, course, rating, 'app'))
  }
  // A round kept in both apps counts once: the app's own copy.
  for (const h of countedHistory(d)) {
    // With its nines and tees filled in, it's scored like any other round.
    const r = asRound(d, h)
    const course = r && courseOf(r.courseId)
    const rating = r && roundRating(course, r)
    if (r && rating && !(course?.parsUnchecked && !r.card)) {
      records.push(record(r, course, rating, '18birdies'))
      continue
    }
    // Otherwise, 18Birdies' own differential. It's only trusted for full
    // 18-hole rounds; how it treats nine holes isn't known.
    if (h.handicap === undefined || h.holeStrokes.length !== 18 || h.holeStrokes.some((x) => !x)) continue
    records.push({ id: h.id, at: h.at, source: '18birdies', label: h.courseName, differential: h.handicap })
  }
  const handicap = handicapIndex(records)

  let nextCourseHandicap: Tracking['nextCourseHandicap']
  const last = finished.filter((r) => roundRating(courseOf(r.courseId), r)).slice(-1)[0]
  if (handicap.index !== undefined && last) {
    const course = courseOf(last.courseId)
    const rating = roundRating(course, last)!
    const holes = last.nineOrder.length === 1 ? 9 : 18
    nextCourseHandicap = {
      strokes: courseHandicap(handicap.index, rating, holes),
      where: `${last.nineOrder.map((n) => course?.nines[n]?.name).join(' / ')} from the ${last.tee} tees`,
      lowerWith: holes === 18 ? scoreToLower(records, rating, Date.now()) : undefined,
    }
  }

  // ---- Strokes gained and short game, from rounds played in the app
  const sgHoles: HoleSG[] = []
  // Group the logged shots once, by round and hole.
  const byHole = new Map<string, Shot[]>()
  for (const x of d.shots) {
    if (x.source !== 'app' || !x.roundId || x.hole === undefined) continue
    const key = `${x.roundId}#${x.hole}`
    const list = byHole.get(key)
    if (list) list.push(x)
    else byHole.set(key, [x])
  }
  const short: ShortGame = { upDowns: 0, upDownChances: 0, scrambles: 0, scrambleChances: 0, threePutts: 0, puttHoles: 0 }
  for (const r of finished) {
    const course = courseOf(r.courseId)
    // Stand-in pars can't say what was on in regulation or what a hole should take.
    if (course?.parsUnchecked && !r.card) continue
    const holes = roundHoles(r, course)
    holes.forEach((hole, i) => {
      const s = r.scores[i]
      if (!s?.strokes) return
      if (s.putts !== undefined && s.putts <= s.strokes) {
        short.puttHoles++
        if (s.putts >= 3) short.threePutts++
        if (!isGreenInRegulation(hole, s)) {
          short.scrambleChances++
          if (s.strokes <= hole.par) short.scrambles++
        }
      }
      const ud = upDownResult(hole, s)
      if (ud !== undefined) {
        short.upDownChances++
        if (ud) short.upDowns++
      }
      const sg = holeSG(hole, s, r.tee, byHole.get(`${r.id}#${i + 1}`) ?? [])
      if (sg) sgHoles.push(sg)
    })
  }

  return { handicap, unrated, nextCourseHandicap, sg: summarizeSG(sgHoles, handicap.index), short }
}

/** Strokes gained on one hole, from its score and the shots you logged there. */
export function holeSG(hole: Hole, s: HoleScore, tee: string, shots: Shot[]): HoleSG | undefined {
  const cardYards = hole.yards && Object.hasOwn(hole.yards, tee) ? hole.yards[tee] : undefined
  const logged = shotsOnHole(hole, shots, greenMiddle(hole.green), yardsBetween, cardYards)
  return holeStrokesGained(hole, s, { ...logged, teeYards: logged.teeYards ?? cardYards })
}

/** Strokes gained on each hole of one round, where it can be worked out. */
export function roundSG(d: AppData, r: Round): (HoleSG | undefined)[] {
  const holes = roundHoles(r, d.courses.find((c) => c.id === r.courseId))
  const mine = d.shots.filter((x) => x.source === 'app' && x.roundId === r.id)
  return holes.map((hole, i) => {
    const s = r.scores[i]
    return s?.strokes ? holeSG(hole, s, r.tee, mine.filter((x) => x.hole === i + 1)) : undefined
  })
}
