import { clubStats, clubTip, distanceSuggestions, fairwayCounts, greenCounts, insights, matchClub, scoring, statsForClub } from '../domain/learning'
import type { ClubStats } from '../domain/learning'
import type { Club, LngLat, Round, Shot } from '../domain/types'
import type { AppData } from './data'
import { newId } from './helpers'
import { tracking } from './tracking'

/** Everything the caddy has learned from your shots and rounds. */
export function gameSummary(d: AppData) {
  const stats = clubStats(d.shots, d.bag)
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
    tracking: tracking(d),
  }
}

/** What the caddy allows for with one club: your usual miss and distance. */
export function tipFor(d: AppData, all: ClubStats[], club: Club | undefined) {
  const stats = statsForClub(all, club)
  return { stats, tip: clubTip(stats, greenCounts(d.history), club?.name ?? '') }
}

/** A shot not marked within this long is given up on (you forgot, or played on). */
const PENDING_MS = 20 * 60 * 1000

/** The shot on this hole still waiting for "Ball's here", if any. */
export function pendingShot(d: AppData, round: Round | undefined, hole: number, now = Date.now()): Shot | undefined {
  if (!round) return undefined
  const last = d.shots.filter((s) => s.roundId === round.id && s.source === 'app').sort((a, b) => b.at - a.at)[0]
  // A shot on another hole is never joined to this one: that would make a
  // 7 iron "go" from the last green to the next tee.
  return last && !last.to && last.hole === hole && now - last.at < PENDING_MS ? last : undefined
}

/**
 * The last shot on this hole that has finished, so you can say it was a
 * mishit right away. Gone once you move to another hole or it gets old.
 */
export function lastFinished(d: AppData, round: Round | undefined, hole: number, now = Date.now()): Shot | undefined {
  if (!round) return undefined
  const last = d.shots
    .filter((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole && s.to)
    .sort((a, b) => b.at - a.at)[0]
  return last && now - last.at < PENDING_MS ? last : undefined
}

/** Shots closer than this aren't a shot: you logged twice from the same spot. */
const MIN_SHOT_YARDS = 5
/** A shot left unmarked longer than this is given up on. */
const MAX_UNMARKED_YARDS = 400
/** You're still standing where you logged it. */
const SAME_SPOT_YARDS = 10

/**
 * The shot you just logged from where you're standing, for the "Logged"
 * note and its Undo. Worked out from your data, so it survives a tab switch.
 */
export function justLogged(
  d: AppData,
  round: Round | undefined,
  hole: number,
  here: LngLat | undefined,
  yardsFrom: (a: LngLat, b: LngLat) => number,
  now = Date.now(),
): Shot | undefined {
  const p = pendingShot(d, round, hole, now)
  return p && here && yardsFrom(p.from, here) <= SAME_SPOT_YARDS ? p : undefined
}

/**
 * Logs a shot about to be hit. If the last shot on this hole was never
 * marked, where you're standing now is where it finished.
 */
export function logShot(
  d: AppData,
  round: Round,
  shot: { club: Club; from: LngLat; aim?: LngLat; aimYards?: number; playsLike?: number; hole: number },
  yardsFrom: (a: LngLat, b: LngLat) => number,
  now = Date.now(),
): AppData {
  const prev = pendingShot(d, round, shot.hole, now)
  const gone = prev ? yardsFrom(prev.from, shot.from) : 0
  const shots = d.shots.map((s) =>
    s === prev && gone >= MIN_SHOT_YARDS && gone <= MAX_UNMARKED_YARDS ? { ...s, to: shot.from } : s,
  )
  const next: Shot = {
    id: newId('shot'),
    source: 'app',
    at: now,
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

/**
 * Takes back a shot you just logged, and un-finishes the shot before it if
 * logging this one is what marked where it stopped.
 */
export function undoShot(d: AppData, id: string): AppData {
  const shot = d.shots.find((s) => s.id === id)
  if (!shot) return d
  const before = d.shots
    .filter((s) => s.id !== id && s.roundId === shot.roundId && s.source === 'app' && s.at <= shot.at)
    .sort((a, b) => b.at - a.at)[0]
  return {
    ...d,
    shots: d.shots
      .filter((s) => s.id !== id)
      .map((s) => {
        if (s !== before || !s.to || s.to[0] !== shot.from[0] || s.to[1] !== shot.from[1]) return s
        const { to: _to, ...rest } = s
        return rest
      }),
  }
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
