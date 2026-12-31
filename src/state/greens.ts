import { greenCounts } from '../domain/learning'
import { isGreenInRegulation, roundHoles } from '../domain/scoring'
import type { MissCounts, PastRound, Round } from '../domain/types'
import { parsAreReal } from './courseLibrary'
import type { AppData } from './data'
import { countedHistory, keptTwice } from './imported'

/**
 * Greens hit and missed, and which way, over the rounds given: what you
 * tapped (Short, GIR, Long or No Chance) and imported totals. A hole you
 * didn't tap is worked out from strokes and putts, so it has no direction.
 * Rounds still being played wait until they're finished, so the advice
 * doesn't shift under you mid-round.
 */
export function greensPlayed(
  d: AppData,
  rounds: Round[] = d.rounds.filter((r) => r.finishedAt),
  history: PastRound[] = countedHistory(d),
): MissCounts {
  const c = greenCounts(history)
  const twins = keptTwice(d)
  for (const r of rounds) {
    const course = d.courses.find((x) => x.id === r.courseId)
    // Stand-in pars can't say what was on in regulation; your own tap can.
    const real = parsAreReal(r, course)
    let ways = 0
    roundHoles(r, course).forEach((hole, i) => {
      const s = r.scores[i]
      if (!s?.strokes) return
      if (!s.green && (!real || s.putts === undefined || s.putts > s.strokes)) return
      c.tracked++
      if (isGreenInRegulation(hole, s)) c.hit++
      if (s.green === 'short' || s.green === 'long') {
        c[s.green]++
        ways++
      }
    })
    if (ways) continue
    // Also kept in another app, which counts once, as this copy. It has no
    // directions of its own, so the other copy's aren't lost.
    const other = d.history.find((h) => twins.get(h.id) === r)?.greens
    if (other) for (const w of ['left', 'right', 'short', 'long'] as const) c[w] += other[w]
  }
  return c
}
