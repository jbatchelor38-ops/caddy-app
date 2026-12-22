import { missedGreen, roundHoles } from '../domain/scoring'
import type { Course, HoleScore, Round, RoundOriginal, Shot } from '../domain/types'
import type { AppData } from './data'
import { whereInRound } from './log'
import { nineChoices } from './round'
import type { NineChoice } from './round'

/**
 * Correcting a finished round. Changes are made to a draft and only reach
 * the saved round when you say Save. Everything worked out from rounds (the
 * handicap, stats, trends, debrief and recap) is computed from the saved
 * round each time, so it follows on its own.
 */
export interface RoundDraft {
  round: Round
  /** The round's shots logged in the app. */
  shots: Shot[]
}

const isMine = (id: string) => (s: Shot) => s.source === 'app' && s.roundId === id

export function draftOf(d: AppData, id: string): RoundDraft | undefined {
  const round = d.rounds.find((r) => r.id === id && r.finishedAt)
  return round && { round, shots: d.shots.filter(isMine(id)) }
}

/** The app's data with the draft in place of the saved round. */
function withDraft(d: AppData, draft: RoundDraft): AppData {
  const { id } = draft.round
  const left = new Map(draft.shots.map((s) => [s.id, s]))
  const shots = d.shots.flatMap((s) => {
    if (!isMine(id)(s)) return [s]
    const now = left.get(s.id)
    left.delete(s.id)
    return now ? [now] : []
  })
  return { ...d, rounds: d.rounds.map((r) => (r.id === id ? draft.round : r)), shots: [...shots, ...left.values()] }
}

/** Runs one of the app's usual changes (a score, a player, a shot) on the draft instead of the saved data. */
export function changeDraft(d: AppData, draft: RoundDraft, fn: (d: AppData) => AppData): RoundDraft {
  return draftOf(fn(withDraft(d, draft)), draft.round.id) ?? draft
}

const snapshot = ({ round: r, shots }: RoundDraft): RoundOriginal => ({
  courseId: r.courseId,
  courseName: r.courseName,
  nineOrder: r.nineOrder,
  tee: r.tee,
  scores: r.scores,
  ...(r.group ? { group: r.group } : {}),
  ...(r.card ? { card: r.card } : {}),
  shots,
})

/** Blank answers and answers that were never given are the same thing. */
const same = (a: RoundOriginal, b: RoundOriginal) => {
  const flat = (o: RoundOriginal) =>
    JSON.stringify([o.courseId, o.nineOrder, o.tee, o.scores.map((s) => Object.entries(s).filter(([, v]) => v !== undefined).sort()), o.group ?? [], o.shots])
  return flat(a) === flat(b)
}

export function draftChanged(d: AppData, draft: RoundDraft): boolean {
  const saved = draftOf(d, draft.round.id)
  return Boolean(saved && !same(snapshot(saved), snapshot(draft)))
}

/** The last hole (1-based) with anything recorded on it. */
export function lastHoleUsed(d: AppData, draft: RoundDraft): number {
  const { round, shots } = draft
  const used = (s: HoleScore) => Object.values(s).some((v) => v !== undefined)
  let last = 0
  round.scores.forEach((s, i) => { if (used(s)) last = Math.max(last, i + 1) })
  for (const p of round.group ?? []) p.strokes.forEach((s, i) => { if (s !== null) last = Math.max(last, i + 1) })
  for (const s of shots) last = Math.max(last, s.hole ?? 0)
  for (const e of d.log) if (e.roundId === round.id) last = Math.max(last, e.hole)
  return last
}

/** The nines this round could have been: never fewer holes than you recorded. */
export function layoutChoices(course: Course, lastHole: number): NineChoice[] {
  return nineChoices(course.nines.map((n) => n.name)).filter(
    (c) => c.v.split(',').reduce((n, i) => n + course.nines[Number(i)].holes.length, 0) >= lastHole,
  )
}

/**
 * Moves the round to another course, nines or tees. Scores stay on the hole
 * they were played (your 1st is still your 1st). Answers that no longer fit
 * the hole, such as a fairway on what's now a par 3, are cleared.
 */
export function setLayout(draft: RoundDraft, course: Course, nineOrder: number[], tee: string): RoundDraft {
  const { group, card, ...rest } = draft.round
  const base: Round = { ...rest, courseId: course.id, courseName: course.name, nineOrder, tee }
  // A kept scorecard belongs to the nines and tees it was for. New tees on
  // the same nines keep its pars.
  if (card && rest.courseId === course.id && rest.nineOrder.join() === nineOrder.join()) {
    base.card = rest.tee === tee ? card : { holes: card.holes.map(({ yards: _, ...h }) => h) }
  }
  const holes = roundHoles(base, course)
  const scores = holes.map((h, i): HoleScore => {
    const s = { ...rest.scores[i] }
    if (h.par <= 3) delete s.fairway
    if (!missedGreen(h, s)) delete s.upDown
    return s
  })
  const round: Round = { ...base, scores, current: Math.min(rest.current, holes.length - 1) }
  if (group) round.group = group.map((p) => ({ ...p, strokes: holes.map((_, i) => p.strokes[i] ?? null) }))
  return { ...draft, round }
}

/** Caddy Log notes remember the course hole they were made on, for "last time here". */
function relocateLog(d: AppData, round: Round): AppData {
  const course = d.courses.find((c) => c.id === round.courseId)
  return {
    ...d,
    log: d.log.map((e) => {
      if (e.roundId !== round.id) return e
      const { courseId: _c, nine: _n, holeNumber: _h, ...rest } = e
      return { ...rest, ...whereInRound(round, course, e.hole) }
    }),
  }
}

function put(d: AppData, draft: RoundDraft): AppData {
  const before = d.rounds.find((r) => r.id === draft.round.id)
  const next = withDraft(d, draft)
  const moved = before && (before.courseId !== draft.round.courseId || before.nineOrder.join() !== draft.round.nineOrder.join())
  return moved ? relocateLog(next, draft.round) : next
}

/** Saves the corrections, keeping the round as it was first finished. */
export function saveDraft(d: AppData, draft: RoundDraft, now = Date.now()): AppData {
  const saved = draftOf(d, draft.round.id)
  if (!saved || !draftChanged(d, draft)) return d
  return put(d, { ...draft, round: { ...draft.round, editedAt: now, original: saved.round.original ?? snapshot(saved) } })
}

/** Takes the last save back: the round exactly as it was before it. */
export const undoSave = (d: AppData, before: RoundDraft): AppData => (draftOf(d, before.round.id) ? put(d, before) : d)

/** Puts the round back the way it was first finished. */
export function restoreOriginal(d: AppData, id: string, now = Date.now()): AppData {
  const saved = draftOf(d, id)
  const o = saved?.round.original
  if (!saved || !o) return d
  const { original: _o, group: _g, card: _c, ...rest } = saved.round
  const { shots, ...was } = o
  // Marked as changed, so a backup made in between counts as out of date.
  return put(d, { round: { ...rest, ...was, current: Math.min(rest.current, was.scores.length - 1), editedAt: now }, shots })
}
