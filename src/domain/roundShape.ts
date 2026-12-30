import type { Hole, HoleScore } from './types'

/** How a hole went against its par. Matches the marks on the scorecard. */
export type HoleMark = 'under' | 'par' | 'bogey' | 'double' | 'more'

export interface ShapeHole {
  /** Strokes over par: 0 for a par, less than 0 under it. Missing when the hole has no score. */
  over?: number
  mark?: HoleMark
}

/** Every hole of a round against its par, in the order it was played. */
export function roundShape(holes: Hole[], scores: HoleScore[]): ShapeHole[] {
  return holes.map((h, i) => {
    const s = scores[i]?.strokes
    if (!s) return {}
    const over = s - h.par
    return { over, mark: over < 0 ? 'under' : over === 0 ? 'par' : over === 1 ? 'bogey' : over === 2 ? 'double' : 'more' }
  })
}

const NAMES: [HoleMark, string, string][] = [
  ['under', 'birdie or better', 'birdies or better'],
  ['par', 'par', 'pars'],
  ['bogey', 'bogey', 'bogeys'],
  ['double', 'double bogey', 'double bogeys'],
  ['more', 'triple or worse', 'triples or worse'],
]

/** "1 birdie or better, 4 pars, 9 bogeys", for a screen reader. */
export function shapeWords(shape: ShapeHole[]): string {
  return NAMES.flatMap(([m, one, many]) => {
    const n = shape.filter((h) => h.mark === m).length
    return n ? [`${n} ${n === 1 ? one : many}`] : []
  }).join(', ')
}
