import { clubStats, clubTip, distanceSuggestions, fairwayCounts, greenCounts, insights, matchClub, scoring, statsForClub } from '../domain/learning'
import type { ClubStats } from '../domain/learning'
import type { Club, LngLat, Round, Shot } from '../domain/types'
import type { AppData } from './data'
import { newId } from './helpers'

/** Everything the caddy has learned from your shots and rounds. */
export function gameSummary(d: AppData) {
  const stats = clubStats(d.shots)
  const fairways = fairwayCounts(d.rounds.map((r) => r.scores), d.history)
  const greens = greenCounts(d.history)
  const appRounds = d.rounds
    .filter((r) => r.finishedAt && r.scores.length === 18)
    .map((r) => {
      const strokes = r.scores.reduce((a, s) => a + (s.strokes ?? 0), 0)
      const puttsEntered = r.scores.every((s) => s.putts !== undefined)
      return {
        at: r.startedAt,
        strokes,
        complete: r.scores.every((s) => s.strokes),
        putts: puttsEntered ? r.scores.reduce((a, s) => a + (s.putts ?? 0), 0) : undefined,
      }
    })
  const pastRounds = d.history
    .filter((h) => h.holeStrokes.length === 18)
    .map((h) => ({ at: h.at, strokes: h.strokes, complete: h.holeStrokes.every((x) => x !== null), putts: h.putts }))
  return {
    stats,
    fairways,
    greens,
    insights: insights(fairways, greens, stats),
    suggestions: distanceSuggestions(d.bag, stats),
    scoring: scoring([...appRounds, ...pastRounds]),
  }
}

/** What the caddy allows for with one club: your usual miss and distance. */
export function tipFor(d: AppData, all: ClubStats[], club: Club | undefined) {
  const stats = statsForClub(all, club)
  return { stats, tip: clubTip(stats, greenCounts(d.history), club?.name ?? '') }
}

/** A shot not marked within this long is given up on (you forgot, or played on). */
const PENDING_MS = 20 * 60 * 1000

/** The shot in this round still waiting for "Ball's here", if any. */
export function pendingShot(d: AppData, round: Round | undefined, now = Date.now()): Shot | undefined {
  if (!round) return undefined
  const last = d.shots.filter((s) => s.roundId === round.id && s.source === 'app').sort((a, b) => b.at - a.at)[0]
  return last && !last.to && now - last.at < PENDING_MS ? last : undefined
}

/** A shot left unmarked longer than this is given up on. */
const MAX_UNMARKED_YARDS = 400

/**
 * Logs a shot about to be hit. If the last shot in the round was never
 * marked, where you're standing now is where it finished.
 */
export function logShot(
  d: AppData,
  round: Round,
  shot: { club: Club; from: LngLat; aim?: LngLat; aimYards?: number; playsLike?: number; hole: number },
  yardsFrom: (a: LngLat, b: LngLat) => number,
): AppData {
  const prev = pendingShot(d, round)
  const shots = d.shots.map((s) =>
    s === prev && yardsFrom(s.from, shot.from) <= MAX_UNMARKED_YARDS && yardsFrom(s.from, shot.from) > 5 ? { ...s, to: shot.from } : s,
  )
  const next: Shot = {
    id: newId('shot'),
    source: 'app',
    at: Date.now(),
    roundId: round.id,
    hole: shot.hole,
    clubName: shot.club.name,
    clubId: shot.club.id,
    from: shot.from,
  }
  if (shot.aim) next.aim = shot.aim
  if (shot.aimYards !== undefined) next.aimYards = Math.round(shot.aimYards)
  if (shot.playsLike !== undefined) next.playsLike = shot.playsLike
  return { ...d, shots: [...shots, next] }
}

/** Marks where a shot finished. */
export function markShot(d: AppData, id: string, at: LngLat): AppData {
  return { ...d, shots: d.shots.map((s) => (s.id === id ? { ...s, to: at } : s)) }
}

export function setShotExcluded(d: AppData, id: string, excluded: boolean): AppData {
  return {
    ...d,
    shots: d.shots.map((s) => {
      if (s.id !== id) return s
      const { excluded: _old, ...rest } = s
      return excluded ? { ...rest, excluded: true } : rest
    }),
  }
}

export function removeShot(d: AppData, id: string): AppData {
  return { ...d, shots: d.shots.filter((s) => s.id !== id) }
}

/** Shots with this bag club, newest first. */
export function shotsForClub(d: AppData, club: Club): Shot[] {
  return d.shots.filter((s) => s.clubId === club.id || matchClub(s.clubName, [club])).sort((a, b) => b.at - a.at)
}
