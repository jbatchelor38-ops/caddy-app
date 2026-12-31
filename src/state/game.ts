import { clubStats, clubTip, distanceSuggestions, fairwayCounts, insights, matchClub, scoring, statsForClub } from '../domain/learning'
import type { ClubStats } from '../domain/learning'
import { atTee } from '../domain/tee'
import type { Weather } from '../domain/playsLike'
import type { BallLie, Club, Hole, LngLat, Round, Shot, Stance } from '../domain/types'
import { yardsBetween } from '../geo/geo'
import type { AppData } from './data'
import { greensPlayed } from './greens'
import { countedHistory, everyHole, pastPutts } from './imported'
import { newId } from './helpers'
import { tracking } from './tracking'

/** Everything the caddy has learned from your shots and rounds. */
export function gameSummary(d: AppData) {
  const stats = clubStats(d.shots, d.bag)
  // A round kept in both apps counts once.
  const history = countedHistory(d)
  const fairways = fairwayCounts(d.rounds.map((r) => r.scores), history)
  const greens = greensPlayed(d)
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
  const pastRounds = history
    .filter((h) => h.holeStrokes.length === 18)
    .map((h) => ({ at: h.at, strokes: h.strokes, complete: everyHole(h), putts: pastPutts(h) }))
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
  return { stats, tip: clubTip(stats, greensPlayed(d), club?.name ?? '') }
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

/** Where the ball sits, and how sure GPS is of the spot, kept with the shot. */
export interface BallSpot {
  lie?: BallLie
  stance?: Stance
  /** GPS accuracy in yards. */
  error?: number
  /** The club the caddy recommended, by name. */
  advised?: string
  weather?: Weather
}

/** A reading older than this isn't the wind the shot was hit in. */
const FRESH_WEATHER_MS = 60 * 60 * 1000

const spotFields = (b: BallSpot, now: number): Partial<Shot> => ({
  ...(b.lie ? { lie: b.lie } : {}),
  ...(b.stance ? { stance: b.stance } : {}),
  ...(b.error !== undefined ? { fromError: Math.round(b.error) } : {}),
  ...(b.advised ? { advised: b.advised } : {}),
  ...(b.weather && Math.abs(now - b.weather.at) < FRESH_WEATHER_MS
    ? {
        wind: { mph: Math.round(b.weather.windMph), from: Math.round(b.weather.windFromDeg) },
        ...(b.weather.tempF !== undefined ? { tempF: Math.round(b.weather.tempF) } : {}),
      }
    : {}),
})
const finishAt = (s: Shot, at: LngLat, error: number | undefined): Shot => ({ ...s, to: at, ...(error !== undefined ? { toError: Math.round(error) } : {}) })
/** Waiting again for where it stopped. */
function unfinish(s: Shot): Shot {
  const { to: _to, toError: _e, ...rest } = s
  return rest
}

/** Where the phone was when a shot was tapped in: the ball, or the cart by the tee. */
export const tappedAt = (s: Shot): LngLat => s.phone ?? s.from

/** No shot tracked on this hole yet, so the next one is the tee shot. */
export const firstOnHole = (d: AppData, round: Round, hole: number): boolean =>
  !d.shots.some((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole)

/**
 * Where the shot about to be hit starts. The first one on a hole starts at
 * the tee box even with the phone in the cart; the rest start where you're
 * standing, and so does a tee shot from a box that isn't the mapped one. GPS accuracy is left off a tee start, since GPS didn't measure it.
 */
export function shotStart(
  d: AppData,
  round: Round,
  hole: number,
  phone: LngLat,
  view: Pick<Hole, 'tee' | 'green'>,
  onTee: boolean,
  error?: number,
): { from: LngLat; phone?: LngLat; error?: number } {
  return view.tee && onTee && atTee(view, phone) && firstOnHole(d, round, hole) ? { from: view.tee, phone } : { from: phone, error }
}

/**
 * The aim to keep with a shot: only one it was really played at, so a spot
 * you tapped, or the green when this club can reach it. A drive "aimed at
 * the green" would read as a huge miss. What it played like was worked out
 * from the phone, so it's scaled to where the shot starts.
 */
export function realAim(
  p: { from: LngLat; phone: LngLat; club: Club | undefined; target?: LngLat; middle?: LngLat; playsLike?: number },
  yardsFrom: (a: LngLat, b: LngLat) => number,
): { aim?: LngLat; aimYards?: number; playsLike?: number } {
  const aim = p.target ?? p.middle
  if (!p.club || !aim) return {}
  const aimYards = yardsFrom(p.from, aim)
  if (!p.target && Math.abs(aimYards - p.club.carry) > p.club.carry * 0.15) return {}
  const fromPhone = yardsFrom(p.phone, aim)
  const playsLike = p.playsLike !== undefined && fromPhone > 0 ? Math.round((p.playsLike * aimYards) / fromPhone) : p.playsLike
  return { aim, aimYards, ...(playsLike !== undefined ? { playsLike } : {}) }
}

/** A target you tapped: when, and where you stood. */
export interface TargetSet {
  at: number
  from?: LngLat
}
/** Still at the same ball. */
const SAME_BALL_YARDS = 20

/**
 * The target was for a shot you've already hit: tapped before it, or while
 * you were still standing there. One you tapped on the way to your ball, or
 * at it, is for the shot you're about to hit.
 */
export function targetIsOld(d: AppData, round: Round, hole: number, view: Pick<Hole, 'tee' | 'green'>, set: TargetSet | undefined, here: LngLat | undefined, yardsFrom: (a: LngLat, b: LngLat) => number): boolean {
  const last = d.shots.filter((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole).sort((a, b) => b.at - a.at)[0]
  if (!set) return false
  // The drive wasn't tracked: a target tapped on the tee was for it all the same.
  if (!last) return atTee(view, set.from) && Boolean(here) && !atTee(view, here)
  // Tapped again without moving: it's still this ball.
  if (here && yardsFrom(tappedAt(last), here) < MIN_SHOT_YARDS) return false
  return set.at <= last.at || Boolean(set.from && yardsFrom(set.from, tappedAt(last)) <= SAME_BALL_YARDS)
}

/** Picked or cleared a target after tapping At My Ball, still over the ball: that's what this shot is aimed at. */
export function aimPending(d: AppData, round: Round, hole: number, here: LngLat, target: LngLat | undefined, middle: LngLat | undefined, yardsFrom: (a: LngLat, b: LngLat) => number): AppData {
  const p = justLogged(d, round, hole, here, yardsFrom)
  if (!p) return d
  const { aim: _a, aimYards: _y, playsLike: _p, ...rest } = p
  const club = d.bag.find((c) => c.id === p.clubId)
  const next = realAim({ from: p.from, phone: here, club, target, middle }, yardsFrom)
  const shot: Shot = { ...rest, ...(next.aim ? { aim: next.aim, aimYards: Math.round(next.aimYards!) } : {}) }
  return { ...d, shots: d.shots.map((s) => (s === p ? shot : s)) }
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
  return p && here && yardsFrom(tappedAt(p), here) <= SAME_SPOT_YARDS ? p : undefined
}

/**
 * Logs a shot about to be hit. If the last shot on this hole was never
 * marked, where you're standing now is where it finished.
 */
export function logShot(
  d: AppData,
  round: Round,
  shot: { club: Club; from: LngLat; phone?: LngLat; aim?: LngLat; aimYards?: number; playsLike?: number; hole: number; part?: boolean } & BallSpot,
  yardsFrom: (a: LngLat, b: LngLat) => number,
  now = Date.now(),
): AppData {
  const prev = pendingShot(d, round, shot.hole, now)
  const gone = prev ? yardsFrom(prev.from, shot.from) : 0
  const shots = d.shots.map((s) =>
    s === prev && gone >= MIN_SHOT_YARDS && gone <= MAX_UNMARKED_YARDS ? finishAt(s, shot.from, shot.error) : s,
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
    ...(shot.part ? { excluded: true, partial: true } : {}),
    ...(shot.phone ? { phone: shot.phone } : {}),
    ...spotFields(shot, now),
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
        return unfinish(s)
      }),
  }
}

/** Marks where a shot finished. */
export function markShot(d: AppData, id: string, at: LngLat, error?: number): AppData {
  return { ...d, shots: d.shots.map((s) => (s.id === id ? finishAt(s, at, error) : s)) }
}

/** What a shot says about its club: a clean strike, a mishit, or a part swing on purpose. */
export type ShotUse = 'clean' | 'mishit' | 'part'
export const SHOT_USES: [ShotUse, string][] = [
  ['clean', 'Clean'],
  ['mishit', 'Mishit'],
  ['part', 'Part Swing'],
]
export const shotUse = (s: Shot): ShotUse => (!s.excluded ? 'clean' : s.partial ? 'part' : 'mishit')

export function setShotUse(d: AppData, id: string, use: ShotUse): AppData {
  return {
    ...d,
    shots: d.shots.map((s) => {
      if (s.id !== id) return s
      const { excluded: _old, partial: _part, ...rest } = s
      return use === 'clean' ? rest : use === 'part' ? { ...rest, excluded: true, partial: true } : { ...rest, excluded: true }
    }),
  }
}

export const setShotExcluded = (d: AppData, id: string, excluded: boolean): AppData => setShotUse(d, id, excluded ? 'mishit' : 'clean')

/** Says where a shot was hit from, or takes that back. */
export function setShotLie(d: AppData, id: string, lie: BallLie | undefined, stance: Stance | undefined): AppData {
  return {
    ...d,
    shots: d.shots.map((s) => {
      if (s.id !== id) return s
      const { lie: _l, stance: _s, ...rest } = s
      return { ...rest, ...(lie ? { lie } : {}), ...(stance ? { stance } : {}) }
    }),
  }
}

export function removeShot(d: AppData, id: string): AppData {
  return { ...d, shots: d.shots.filter((s) => s.id !== id) }
}

/**
 * Deletes a shot in the round being played. If it's the one you're walking
 * to, the shot before it is waiting again, as if this one was never tapped;
 * once that's too old to pick up, it keeps where it finished.
 */
export function deleteLiveShot(d: AppData, round: Round, id: string, now = Date.now()): AppData {
  const shot = d.shots.find((s) => s.id === id)
  if (!shot || shot.hole === undefined || pendingShot(d, round, shot.hole, now)?.id !== id) return removeShot(d, id)
  const undone = undoShot(d, id)
  return pendingShot(undone, round, shot.hole, now) ? undone : removeShot(d, id)
}

/** Shots with this bag club, newest first. */
export function shotsForClub(d: AppData, club: Club): Shot[] {
  return d.shots.filter((s) => s.clubId === club.id || matchClub(s.clubName, [club])).sort((a, b) => b.at - a.at)
}

/** Closer to the green than this is a chip or pitch: tracked, but kept out of the club's distances. */
export const TRACK_MIN_YARDS = 50

export interface BallPress {
  data: AppData
  /** The shot started from where you're standing. */
  started?: string
  /** The shot that finished where you're standing. */
  finished?: string
}

/**
 * "At My Ball": one tap when you reach your ball and set up. The shot you
 * were walking after finishes here, and the next one starts here with the
 * club in hand. On the green it only finishes the last one.
 */
export function atMyBall(
  d: AppData,
  round: Round,
  press: { hole: number; here: LngLat; phone?: LngLat; club?: Club; aim?: LngLat; aimYards?: number; playsLike?: number; startNew: boolean; /** A chip or pitch: tracked, but it says nothing about the club's full distance. */ part?: boolean } & BallSpot,
  yardsFrom: (a: LngLat, b: LngLat) => number,
  now = Date.now(),
): BallPress {
  const prev = pendingShot(d, round, press.hole, now)
  // Tapped again from the same spot: you're still at this ball.
  if (prev && yardsFrom(tappedAt(prev), press.here) < MIN_SHOT_YARDS) return { data: d }
  let data = d
  let finished: string | undefined
  if (prev) {
    const gone = yardsFrom(prev.from, press.here)
    if (gone <= MAX_UNMARKED_YARDS) {
      data = markShot(data, prev.id, press.here, press.error)
      finished = prev.id
    }
  }
  if (!press.startNew || !press.club) return { data, finished }
  const next: Shot = {
    id: newId('shot'),
    source: 'app',
    at: now,
    roundId: round.id,
    hole: press.hole,
    clubName: press.club.name,
    clubId: press.club.id,
    from: press.here,
    ...(press.part ? { excluded: true, partial: true } : {}),
    ...(press.phone ? { phone: press.phone } : {}),
    ...spotFields(press, now),
  }
  if (press.aim) next.aim = press.aim
  if (press.aimYards !== undefined) next.aimYards = Math.round(press.aimYards)
  if (press.playsLike !== undefined) next.playsLike = press.playsLike
  return { data: { ...data, shots: [...data.shots, next] }, started: next.id, finished }
}

/** A drive farther than your longest club plus this was more than one shot. */
const LONGEST_EXTRA_YARDS = 60
/** Closer than this to the tee, the ball you're at is the tee shot itself. */
const MISSED_MIN_YARDS = 30

/**
 * The first shot tracked on this hole started down the fairway, so the tee
 * shot was never tracked. Both its ends are known all the same: the mapped
 * tee, and the ball you tapped at. The club is only a guess for you to check:
 * what you hit from this tee last time, or else what fits.
 */
export function missedTeeShot(d: AppData, round: Round, hole: number, view: Pick<Hole, 'tee' | 'green' | 'par'>): { to: LngLat; yards: number; club: Club } | undefined {
  const here = d.shots.filter((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole)
  const [first] = here
  const { tee } = view
  if (here.length !== 1 || !tee || atTee(view, tappedAt(first))) return undefined
  const yards = yardsBetween(tee, first.from)
  const bag = d.bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => b.carry - a.carry)
  if (!bag.length || yards < MISSED_MIN_YARDS || yards > Math.min(MAX_UNMARKED_YARDS, bag[0].carry + LONGEST_EXTRA_YARDS)) return undefined
  const before = d.shots
    .filter((s) => s.source === 'app' && s.roundId !== round.id && yardsBetween(s.from, tee) < SAME_SPOT_YARDS)
    .sort((a, b) => b.at - a.at)
    .map((s) => bag.find((c) => c.id === s.clubId))
    .find(Boolean)
  const nearest = [...bag].sort((a, b) => Math.abs(a.carry - yards) - Math.abs(b.carry - yards))[0]
  return { to: first.from, yards, club: before ?? (view.par > 3 ? bag[0] : nearest) }
}

/** Adds the tee shot you didn't track, just before the one you did. */
export function addTeeShot(d: AppData, round: Round, hole: number, view: Pick<Hole, 'tee' | 'green' | 'par'>, club: Club, id = newId('shot')): { data: AppData; id?: string } {
  const missed = missedTeeShot(d, round, hole, view)
  if (!missed || !view.tee) return { data: d }
  const first = d.shots.find((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole)!
  const shot: Shot = {
    id,
    source: 'app',
    at: first.at - 1000,
    roundId: round.id,
    hole,
    clubName: club.name,
    clubId: club.id,
    from: view.tee,
    to: missed.to,
    lie: 'tee',
    ...(first.fromError !== undefined ? { toError: first.fromError } : {}),
  }
  return { data: { ...d, shots: [...d.shots, shot] }, id: shot.id }
}

/** Takes back an "At My Ball" tap: the new shot goes, and the last one is waiting again. */
export function undoBallPress(d: AppData, press: Omit<BallPress, 'data'>): AppData {
  if (press.started) return undoShot(d, press.started)
  if (!press.finished) return d
  return {
    ...d,
    shots: d.shots.map((s) => {
      return s.id === press.finished ? unfinish(s) : s
    }),
  }
}

/**
 * You hit a different club than the caddy's pick. The aim stays only if it
 * still makes sense for this club: a spot you tapped, or a green it reaches.
 */
export function setShotClub(d: AppData, id: string, club: Club, tappedTarget: boolean): AppData {
  return {
    ...d,
    shots: d.shots.map((s) => {
      if (s.id !== id) return s
      const out: Shot = { ...s, clubName: club.name, clubId: club.id }
      const reaches = s.aimYards !== undefined && Math.abs(s.aimYards - club.carry) <= club.carry * 0.15
      if (!tappedTarget && !reaches) {
        delete out.aim
        delete out.aimYards
        delete out.playsLike
      }
      return out
    }),
  }
}

/**
 * The shot a note you're about to speak is most likely about: the one you
 * just hit (started a little while ago), or else the last one that finished.
 */
export function shotForNote(d: AppData, round: Round | undefined, hole: number, now = Date.now()): Shot | undefined {
  const p = pendingShot(d, round, hole, now)
  if (p && now - p.at >= 15_000) return p
  return lastFinished(d, round, hole, now) ?? p
}
