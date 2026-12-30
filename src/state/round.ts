import { canPutt, FRINGE_YARDS, onGreen } from '../domain/green'
import { atTee } from '../domain/tee'
import { suggestClub } from '../domain/bag'
import type { ClubAdvice } from '../domain/bag'
import { clubsHere, playedLie, punchClub, sandClub } from '../domain/lie'
import type { Steadier } from '../domain/profile'
import { playsLike } from '../domain/playsLike'
import type { PlaysLike, Weather } from '../domain/playsLike'
import { roundHoles } from '../domain/scoring'
import { allowed, tournamentOn } from '../domain/tournament'
import type { BallLie, Club, Course, LngLat, Round } from '../domain/types'
import { bearingBetween, greenMiddle, yardsBetween } from '../geo/geo'
import type { AppData } from './data'
import type { GpsQuality } from './useLocation'

/** Past this from the green you're not playing the hole, so no yardages or club. */
export const FAR_AWAY_YARDS = 700

export function activeRound(d: AppData): { round: Round; course: Course } | undefined {
  const round = d.rounds.find((r) => r.id === d.activeRoundId && !r.finishedAt)
  const course = round && d.courses.find((c) => c.id === round.courseId)
  return round && course ? { round, course } : undefined
}

/** Everything the Hole and Caddy tabs show about the hole in play. */
export function holeView(round: Round, course: Course) {
  const holes = roundHoles(round, course)
  const idx = Math.min(round.current, holes.length - 1)
  const nineIdx = round.nineOrder[Math.floor(idx / 9)]
  return { holes, idx, hole: holes[idx], nineIdx, nine: course.nines[nineIdx] }
}

/** Live conditions for plays-like: weather, and ground height at each end of the shot. */
export interface Conditions {
  weather?: Weather
  fromFt?: number
  toFt?: number
  /** You tend to come up short (from your shots and rounds): lean to the longer club. */
  preferLonger?: boolean
  /** Hitting up a slope: the ball comes up short, so lean to the longer club. */
  uphill?: boolean
  /** Where the ball sits, when you said. */
  lie?: BallLie
  /** Share of your usual distance you get from that lie, from your own shots. */
  lieFactor?: number
  /** A drive or lay-up: a steadier club than this one, when your shots show there is one. */
  steadier?: (club: Club, choices: Club[]) => Steadier | undefined
}

/** Plays-like starts here: shorter shots are feel, and roll matters more than air. */
export const PLAYS_LIKE_MIN_YARDS = 60
/** How far past your longest club (not the driver) a target still counts as in reach. */
const REACH_MARGIN_YARDS = 15
/** Into a headwind at least this strong, take the longer club when between two. */
const CLUB_UP_HEAD_MPH = 5

/** The farthest you could reach with one swing that isn't the driver. */
export function reachYards(bag: Club[]): number | undefined {
  const clubs = bag.filter((c) => c.enabled && c.carry > 0)
  const fairway = clubs.filter((c) => !/driver/i.test(c.name))
  const pool = fairway.length ? fairway : clubs
  return pool.length ? Math.max(...pool.map((c) => c.carry)) + REACH_MARGIN_YARDS : undefined
}

/** What Tournament Mode may show on the Game tab: everything from before the round being played. */
export function beforeToday(d: AppData): AppData {
  const id = d.activeRoundId
  return { ...d, rounds: d.rounds.filter((r) => r.id !== id), shots: d.shots.filter((s) => s.roundId !== id), log: d.log.filter((e) => e.roundId !== id) }
}

/** A round nobody plays straight through: started this long ago, it was probably left open by mistake. */
const LEFT_OVER_MS = 12 * 60 * 60 * 1000
export const leftOver = (r: Round, now = Date.now()): boolean => !r.finishedAt && now - r.startedAt > LEFT_OVER_MS

/** Finishes a round and keeps it. */
export const finishRound = (d: AppData, id: string, now = Date.now()): AppData => ({
  ...d,
  rounds: d.rounds.map((r) => (r.id === id ? { ...r, finishedAt: now } : r)),
  activeRoundId: d.activeRoundId === id ? undefined : d.activeRoundId,
})

/** Whether anything has been scored or tracked in the round yet. */
export const underWay = (d: AppData, r: Round): boolean => r.current > 0 || r.scores.some((s) => s.strokes !== undefined) || d.shots.some((s) => s.roundId === r.id)

/** What wind and air do to a club when the target is out of reach (a drive, a lay-up). */
export interface ClubInWind {
  club: Club
  /** About how far it carries today, wind and temperature counted. */
  carries: number
}

/**
 * The caddy's pick for the target, or else the middle of the green. When
 * the target is in reach, the club is picked for the plays-like distance;
 * the straight distance is still shown. Off the tee or on a lay-up, the
 * caddy says what the wind does to the club you'll hit instead.
 */
export function caddyAdvice(
  d: AppData,
  view: ReturnType<typeof holeView>,
  player: LngLat | undefined,
  quality: GpsQuality,
  target: LngLat | undefined,
  cond: Conditions = {},
) {
  const middle = greenMiddle(view.hole.green)
  const toMiddle = player && middle ? yardsBetween(player, middle) : undefined
  const farAway = toMiddle !== undefined && toMiddle > FAR_AWAY_YARDS
  // You can say you're on the tee when it's mapped somewhere else, or say you're not.
  const onTee = cond.lie ? cond.lie === 'tee' : atTee(view.hole, player)
  const aim = target ?? middle
  const yards = player && target ? yardsBetween(player, target) : toMiddle
  const s = d.settings
  // The gate for Tournament Mode. Everything the caddy says about a shot starts from this pick, so it's closed here.
  const rules = tournamentOn(d)
  const weatherOk = allowed('weather', rules)
  const use = { wind: s.useWind && weatherOk, elevation: s.useElevation && allowed('slope', rules), temperature: s.useTemperature && weatherOk }
  const lie = playedLie(cond.lie, yards)
  // Only the clubs that suit the lie.
  const bag = clubsHere(d.bag, lie, onTee)
  const factor = cond.lieFactor ?? 1
  const longest = reachYards(bag)
  const reach = longest !== undefined ? longest * factor : undefined
  const inReach = yards !== undefined && reach !== undefined && yards <= reach
  const bearing = player && aim ? bearingBetween(player, aim) : undefined

  let pl: PlaysLike | undefined
  if (bearing !== undefined && yards !== undefined && yards >= PLAYS_LIKE_MIN_YARDS && inReach && !farAway) {
    pl = playsLike({ yards, shotBearingDeg: bearing, weather: cond.weather, fromFt: cond.fromFt, toFt: cond.toFt, use })
    // Nothing to adjust for (all off, or nothing known yet): no plays-like.
    if (pl.wind === undefined && pl.elevation === undefined && pl.temperature === undefined) pl = undefined
  }
  const pickYards = pl ? pl.playsLike : yards
  // On the fringe of a deep green the middle can be a pitch away, but the putter is still a real choice.
  const byGreen = Boolean(player && !onTee && canPutt(view.hole.green, player, lie, FRINGE_YARDS) && (!target || onGreen(view.hole.green, target)))
  let advice =
    allowed('clubPick', rules) && quality === 'good' && !farAway && pickYards !== undefined
      ? (lieAdvice(d.bag, lie, yards!) ?? suggestClub(bag, pickYards / factor, { onTee: onTee && !target, byGreen }))
      : undefined

  // A drive or lay-up only has to go down the hole: take the club you can count on.
  const steadier = advice?.club && (advice.kind === 'driver' || (advice.kind === 'layup' && lie !== 'recovery')) ? cond.steadier?.(advice.club, bag) : undefined
  if (advice && steadier) advice = { ...advice, club: steadier.club, label: advice.kind === 'layup' ? `Lay up: ${steadier.club.name}` : steadier.club.name }

  // Into the wind (or the gusts), between two clubs: take the longer one and swing easy.
  const windUp = Boolean(pl && ((pl.headMph ?? 0) >= CLUB_UP_HEAD_MPH || pl.gustPlaysLike))
  // Your habit of coming up short counts too, but not downwind or downhill,
  // where the longer club is how balls end up over the green.
  const helping = Boolean(pl && ((pl.headMph ?? 0) <= -5 || (pl.riseFt ?? 0) <= -15))
  const clubUpReason: 'wind' | 'tendency' | 'uphill' | undefined =
    windUp ? 'wind' : cond.uphill ? 'uphill' : cond.preferLonger && !helping ? 'tendency' : undefined
  const clubUp = Boolean(clubUpReason)
  if (advice?.kind === 'between' && advice.club && advice.alternative && clubUp && advice.alternative.carry > advice.club.carry) {
    advice = { ...advice, club: advice.alternative, alternative: advice.club, label: `${advice.alternative.name} or ${advice.club.name}` }
  }

  // A drive or lay-up: plays-like to the green would describe a shot you
  // aren't hitting, so say what today's wind and air do to this club.
  let clubInWind: ClubInWind | undefined
  if (!pl && advice?.club && (advice.kind === 'driver' || advice.kind === 'layup') && bearing !== undefined && cond.weather) {
    const c = advice.club
    const p = playsLike({ yards: c.carry, shotBearingDeg: bearing, weather: cond.weather, use: { ...use, elevation: false } })
    const carries = c.carry - (p.playsLike - c.carry)
    if (Math.abs(carries - c.carry) >= 3) clubInWind = { club: c, carries }
  }

  const missing = {
    wind: Boolean(pl && use.wind && pl.wind === undefined),
    temperature: Boolean(pl && use.temperature && pl.temperature === undefined),
    elevation: Boolean(pl && use.elevation && pl.elevation === undefined),
  }
  return { advice, yards, playsLike: pl, clubInWind, clubUp, clubUpReason, missing, toTarget: Boolean(target), farAway, onTee, inReach, lie, steadier }
}

/** Lies that call for a shot of their own, whatever the distance. */
function lieAdvice(bag: Club[], lie: BallLie | undefined, yards: number): ClubAdvice | undefined {
  if (lie === 'recovery') {
    const club = punchClub(bag)
    return club && { label: `Punch out: ${club.name}`, club, kind: 'layup' }
  }
  if (lie === 'greensideBunker') {
    const club = sandClub(bag)
    return club && { label: `Splash: ${club.name}`, club, kind: 'pitch' }
  }
  // No putting from the rough.
  if ((lie === 'deepRough' || lie === 'lightRough') && yards <= 15) {
    const club = sandClub(bag)
    return club && { label: `Chip: ${club.name}`, club, kind: 'pitch' }
  }
  return undefined
}

export interface NineChoice {
  /** Comma-separated nine indexes in playing order, e.g. "2,0". */
  v: string
  label: string
  group: 9 | 18
}

/** Every 18 (any two different nines, either order; a lone nine twice) and every single nine. */
export function nineChoices(names: string[]): NineChoice[] {
  const eighteens: NineChoice[] = []
  names.forEach((a, i) =>
    names.forEach((b, j) => {
      if (i !== j) eighteens.push({ v: `${i},${j}`, label: `${a} → ${b}`, group: 18 })
    }),
  )
  const nines: NineChoice[] = names.map((a, i) => ({ v: `${i}`, label: a, group: 9 }))
  // One nine is a whole course: play it once, or twice for 18.
  if (names.length === 1) return [...nines, { v: '0,0', label: `${names[0]}, twice`, group: 18 }]
  return [...eighteens, ...nines]
}
