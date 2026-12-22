import type { PracticePlan } from '../domain/practice'
import { practiceLinks, weeklyChallenge, weekStart } from '../domain/practiceWeek'
import type { AreaRound } from '../domain/practiceWeek'
import { isGreenInRegulation, roundHoles, upDownResult } from '../domain/scoring'
import { practiceFor } from './caddyContext'
import type { AppData } from './data'
import { knownRounds } from './imported'

/** The plan as it stood when the week began, so a round on Wednesday doesn't swap the challenge you're working on. */
export function planAtWeekStart(d: AppData, now: number): PracticePlan {
  const start = weekStart(now)
  return practiceFor({
    ...d,
    rounds: d.rounds.filter((r) => (r.finishedAt ?? Infinity) < start),
    history: d.history.filter((h) => h.at < start),
    shots: d.shots.filter((s) => s.at < start),
  })
}

export function challengeFor(d: AppData, now: number, plan: PracticePlan = planAtWeekStart(d, now)) {
  return weeklyChallenge({ focus: plan.focus.map((f) => f.area), scores: d.practice, handicap: plan.level, level: d.settings.practiceLevel, now })
}

/** Your rounds before and after you took up practicing each part of the game. */
export function practiceResults(d: AppData) {
  const rounds: Record<'putting' | 'shortGame' | 'approach' | 'offTee', AreaRound[]> = { putting: [], shortGame: [], approach: [], offTee: [] }
  for (const r of knownRounds(d)) {
    const course = d.courses.find((c) => c.id === r.courseId)
    // Stand-in pars can't say which greens were hit in regulation.
    if (course?.parsUnchecked && !r.card) continue
    const n = { putting: [0, 0], shortGame: [0, 0], approach: [0, 0], offTee: [0, 0] }
    roundHoles(r, course).forEach((h, i) => {
      const s = r.scores[i]
      if (!s?.strokes) return
      if (s.putts !== undefined && s.putts <= s.strokes) {
        n.putting[1]++
        if (s.putts >= 3) n.putting[0]++
        n.approach[1]++
        if (isGreenInRegulation(h, s)) n.approach[0]++
      }
      const ud = upDownResult(h, s)
      if (ud !== undefined) {
        n.shortGame[1]++
        if (ud) n.shortGame[0]++
      }
      if (h.par > 3 && s.fairway) {
        n.offTee[1]++
        if (s.fairway === 'hit') n.offTee[0]++
      }
    })
    for (const k of Object.keys(n) as (keyof typeof n)[]) if (n[k][1]) rounds[k].push({ at: r.startedAt, hits: n[k][0], of: n[k][1] })
  }
  return practiceLinks(d.practice, rounds)
}
