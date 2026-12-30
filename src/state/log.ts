import { clubLogRead, clubLogTip, isMishit, lastTimeHere, lastTimeLine, logPatterns } from '../domain/caddyLog'
import type { LogEntry } from '../domain/caddyLog'
import type { Course, GroupPlayer, Round, Shot } from '../domain/types'
import type { AppData } from './data'
import { MAX_GROUP } from './data'
import { newId, withRound } from './helpers'

/** The course hole behind a hole of the round (1-based), for "last time here". */
export function whereInRound(round: Round, course: Course | undefined, hole: number): { courseId: string; nine: number; holeNumber: number } | undefined {
  const nine = round.nineOrder[Math.floor((hole - 1) / 9)]
  const h = nine !== undefined ? course?.nines[nine]?.holes[(hole - 1) % 9] : undefined
  return h ? { courseId: round.courseId, nine, holeNumber: h.number } : undefined
}

/**
 * Saves a note. A bad strike tied to a GPS shot also keeps that shot out of
 * the club's distances, the same as tapping Mishit.
 */
export function addLogEntry(d: AppData, entry: Omit<LogEntry, 'id' | 'at'>, now = Date.now(), id = newId('log')): AppData {
  const e: LogEntry = { ...entry, id, at: now }
  const shots = e.shotId && isMishit(e) ? d.shots.map((s) => (s.id === e.shotId ? asMishit(s) : s)) : d.shots
  return { ...d, log: [...d.log, e], shots }
}

/** A bad strike is a mishit, even if it was marked as a part swing. */
function asMishit(s: Shot): Shot {
  const { partial: _p, ...rest } = s
  return { ...rest, excluded: true }
}

/** Takes a note back, and lets its shot count again if the note is what left it out. */
export function removeLogEntry(d: AppData, id: string): AppData {
  const e = d.log.find((x) => x.id === id)
  if (!e) return d
  const log = d.log.filter((x) => x.id !== id)
  const stillMishit = log.some((x) => x.shotId === e.shotId && isMishit(x))
  const shots =
    e.shotId && isMishit(e) && !stillMishit
      ? d.shots.map((s) => {
          if (s.id !== e.shotId) return s
          const { excluded: _x, ...rest } = s
          return rest
        })
      : d.shots
  return { ...d, log, shots }
}

/** Notes from one round, in the order they were written. */
export function roundLog(d: AppData, roundId: string): LogEntry[] {
  return d.log.filter((e) => e.roundId === roundId).sort((a, b) => a.at - b.at)
}

/** Notes on one hole of a round. */
export function holeLog(d: AppData, roundId: string, hole: number): LogEntry[] {
  return roundLog(d, roundId).filter((e) => e.hole === hole)
}

/** What the Caddy tab says from your log about this hole and the club in hand. */
export function logAdvice(d: AppData, round: Round, course: Course | undefined, hole: number, club: string | undefined, fmt?: (y: number) => string) {
  const where = whereInRound(round, course, hole)
  const last = where ? lastTimeHere(d.log, where, round.id) : []
  return {
    lastTime: lastTimeLine(last, fmt),
    clubTip: club ? clubLogTip(clubLogRead(d.log, club)) : undefined,
  }
}

export { logPatterns }

/** Deleting a round takes its notes with it. */
export function deleteRound(d: AppData, id: string): AppData {
  return {
    ...d,
    rounds: d.rounds.filter((r) => r.id !== id),
    log: d.log.filter((e) => e.roundId !== id),
    activeRoundId: d.activeRoundId === id ? undefined : d.activeRoundId,
  }
}

// Group scores

/** Names from your recent rounds, most often first, for one-tap adding. */
export function recentNames(d: AppData, limit = 8): string[] {
  const count = new Map<string, { name: string; n: number; last: number }>()
  for (const r of d.rounds) {
    for (const p of r.group ?? []) {
      const key = p.name.trim().toLowerCase()
      const c = count.get(key)
      count.set(key, { name: p.name.trim(), n: (c?.n ?? 0) + 1, last: Math.max(c?.last ?? 0, r.startedAt) })
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, limit).map((c) => c.name)
}

export function newPlayer(name: string, holes: number): GroupPlayer {
  return { id: newId('player'), name: name.trim().slice(0, 30), strokes: Array.from({ length: holes }, () => null) }
}

/** Adds someone to a round's group, unless they're there already or it's full. */
export function addPlayer(d: AppData, roundId: string, name: string): AppData {
  const r = d.rounds.find((x) => x.id === roundId)
  const clean = name.trim()
  if (!r || !clean) return d
  const group = r.group ?? []
  if (group.length >= MAX_GROUP || group.some((p) => p.name.toLowerCase() === clean.toLowerCase())) return d
  return withRound(d, { ...r, group: [...group, newPlayer(clean, r.scores.length)] })
}

export function removePlayer(d: AppData, roundId: string, playerId: string): AppData {
  const r = d.rounds.find((x) => x.id === roundId)
  if (!r?.group) return d
  const group = r.group.filter((p) => p.id !== playerId)
  const { group: _g, ...rest } = r
  return withRound(d, group.length ? { ...r, group } : rest)
}

export function setPlayerScore(d: AppData, roundId: string, playerId: string, hole: number, strokes: number | undefined): AppData {
  const r = d.rounds.find((x) => x.id === roundId)
  if (!r?.group) return d
  const group = r.group.map((p) => {
    if (p.id !== playerId) return p
    const s = p.strokes.slice()
    while (s.length < r.scores.length) s.push(null)
    s[hole] = strokes ?? null
    return { ...p, strokes: s }
  })
  return withRound(d, { ...r, group })
}

/** You keep the others' scores, and someone's is still missing on this hole (from 0). */
export function groupWaiting(round: Round, hole: number): boolean {
  const group = round.group ?? []
  if (!group.some((p) => (p.strokes[hole] ?? null) === null)) return false
  // Added them but never score them: don't wait for it on every hole.
  return hole === 0 || group.some((p) => p.strokes.slice(0, hole).some((x) => x !== null))
}

/** A player's total and how many holes they've played, for the card and recap. */
export function playerTotal(p: GroupPlayer, from = 0, to = p.strokes.length): { strokes: number; played: number } {
  const s = p.strokes.slice(from, to).filter((x): x is number => x !== null)
  return { strokes: s.reduce((a, b) => a + b, 0), played: s.length }
}
