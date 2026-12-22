/**
 * Scoring by hole type and the mix of scores: how a round is built. Worked
 * out from rounds whose holes are known: the app's, and imported ones with
 * their course, nines and tees filled in.
 */
import { roundHoles } from './scoring'
import type { Course, Round } from './types'

export type MixKey = 'birdie' | 'par' | 'bogey' | 'double' | 'worse'
export const MIX_KEYS: MixKey[] = ['birdie', 'par', 'bogey', 'double', 'worse']
export const MIX_NAMES: Record<MixKey, string> = {
  birdie: 'Birdie or better',
  par: 'Par',
  bogey: 'Bogey',
  double: 'Double',
  worse: 'Triple or worse',
}

export interface ParType {
  par: 3 | 4 | 5
  holes: number
  /** Average strokes over par on these holes. */
  toPar?: number
  average?: number
}

export interface ScoreMix {
  /** Holes with a score. */
  holes: number
  /** Count of each kind of score. */
  counts: Record<MixKey, number>
  /** The same, per 18 holes. */
  per18: Record<MixKey, number>
  byPar: ParType[]
  /** Penalty strokes per 18, where penalties were entered on the round. */
  penaltiesPer18?: number
  /** The par type that costs the most over par per hole. */
  hardest?: 3 | 4 | 5
}

/** Fewer scored holes than this and the mix isn't shown. */
export const MIN_MIX_HOLES = 9
/** A par type needs this many holes before it's averaged. */
export const MIN_PAR_HOLES = 4

const tenth = (v: number) => Math.round(v * 10) / 10

const kind = (diff: number): MixKey => (diff <= -1 ? 'birdie' : diff === 0 ? 'par' : diff === 1 ? 'bogey' : diff === 2 ? 'double' : 'worse')

/** The mix over your last `limit` finished rounds (most recent first). */
export function scoreMix(rounds: Round[], courses: Course[], limit = 20): ScoreMix {
  const counts: Record<MixKey, number> = { birdie: 0, par: 0, bogey: 0, double: 0, worse: 0 }
  const par: Record<3 | 4 | 5, number[]> = { 3: [], 4: [], 5: [] }
  let holes = 0
  let penalties = 0
  let penaltyHoles = 0
  const done = rounds.filter((r) => r.finishedAt).sort((a, b) => b.startedAt - a.startedAt).slice(0, limit)
  for (const r of done) {
    const course = courses.find((c) => c.id === r.courseId)
    // Stand-in pars (all 4s) would make every par 3 look like a birdie chance.
    if (!course || (course.parsUnchecked && !r.card)) continue
    const hs = roundHoles(r, course)
    const anyPenalty = r.scores.some((s) => s?.penalties !== undefined)
    hs.forEach((h, i) => {
      const s = r.scores[i]?.strokes
      if (!s || s <= 0) return
      holes++
      counts[kind(s - h.par)]++
      if (h.par === 3 || h.par === 4 || h.par === 5) par[h.par].push(s - h.par)
      if (anyPenalty) {
        penaltyHoles++
        penalties += r.scores[i]?.penalties ?? 0
      }
    })
  }
  const per18 = Object.fromEntries(MIX_KEYS.map((k) => [k, holes ? tenth((counts[k] / holes) * 18) : 0])) as Record<MixKey, number>
  const byPar: ParType[] = ([3, 4, 5] as const).map((p) => {
    const v = par[p]
    if (v.length < MIN_PAR_HOLES) return { par: p, holes: v.length }
    const toPar = Math.round((v.reduce((a, x) => a + x, 0) / v.length) * 100) / 100
    return { par: p, holes: v.length, toPar, average: tenth(p + toPar) }
  })
  const rated = byPar.filter((p) => p.toPar !== undefined)
  const hardest = rated.length >= 2 ? rated.slice().sort((a, b) => b.toPar! - a.toPar!)[0].par : undefined
  return {
    holes,
    counts,
    per18,
    byPar,
    penaltiesPer18: penaltyHoles >= MIN_MIX_HOLES ? tenth((penalties / penaltyHoles) * 18) : undefined,
    hardest,
  }
}
