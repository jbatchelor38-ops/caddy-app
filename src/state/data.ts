import { addPlayedCourses } from '../data/playedCourses'
import { addMissingStarHillNines, addMissingStarHillRatings, starHillCourse } from '../data/starHill'
import { defaultBag } from '../domain/bag'
import { ALL_TAGS, LOG_KINDS, MAX_NOTE, MAX_PLAN } from '../domain/caddyLog'
import type { LogEntry, LogKind, LogTag } from '../domain/caddyLog'
import { cleanCaddyName, isPersona } from '../domain/persona'
import { isScheme } from '../domain/scheme'
import { isLie, isStance } from '../domain/lie'
import type { Club, Course, GroupPlayer, Hazard, HazardKind, Hole, HoleScore, LngLat, MissCounts, Nine, PastDetails, PastRound, Round, RoundCard, RoundGoal, RoundOriginal, Settings, Shot, TeeRating } from '../domain/types'
import { GAMES, MAX_SCORES_PER_GAME } from '../domain/practiceGames'
import type { PracticeScore } from '../domain/practiceGames'

export interface AppData {
  courses: Course[]
  rounds: Round[]
  bag: Club[]
  /** Shots logged on the course or imported (phase 3). */
  shots: Shot[]
  /** Caddy Log notes: what each shot really did. */
  log: LogEntry[]
  /** Past rounds imported from another app. */
  history: PastRound[]
  /** Scores from practice games. */
  practice: PracticeScore[]
  settings: Settings
  activeRoundId?: string
}

export const DEFAULT_SETTINGS: Settings = {
  units: 'yards',
  keepScreenOn: true,
  imagery: 'esri',
  useWind: true,
  useElevation: true,
  useTemperature: true,
  landingArea: true,
  zoomGreen: true,
  appearance: 'auto',
}

export function defaults(): AppData {
  return {
    courses: [starHillCourse()],
    rounds: [],
    bag: defaultBag(),
    shots: [],
    log: [],
    history: [],
    practice: [],
    settings: DEFAULT_SETTINGS,
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isLngLat = (v: unknown) =>
  Array.isArray(v) &&
  v.length === 2 &&
  v.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
  Math.abs(v[0] as number) <= 180 &&
  Math.abs(v[1] as number) <= 90

/** Bigger than any real golfer's history: a file with more is damaged. */
const MAX_SHOTS = 50000
const MAX_HISTORY = 5000
const MAX_ROUNDS = 5000
const MAX_LOG = 50000
/** A foursome and then some. */
export const MAX_GROUP = 5
/** Names that would clash with built-in object keys. */
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const inRange = (v: unknown, lo: number, hi: number): v is number => finite(v) && v >= lo && v <= hi

function validCourse(c: unknown): c is Course {
  return (
    isObj(c) &&
    typeof c.id === 'string' &&
    typeof c.name === 'string' &&
    isLngLat(c.center) &&
    Array.isArray(c.tees) &&
    Array.isArray(c.nines) &&
    c.nines.length > 0 &&
    c.nines.every(
      (n) =>
        isObj(n) &&
        typeof n.name === 'string' &&
        Array.isArray(n.holes) &&
        n.holes.every((h) => isObj(h) && typeof h.number === 'number' && typeof h.par === 'number' && isObj(h.green)),
    )
  )
}

/** The flags a course from your 18Birdies rounds carries: kept only when they look right. */
function cleanCourseFlags(c: Course): Course {
  const { source, unplaced, parsUnchecked, historyPar, favorite, ...rest } = c
  const out: Course = { ...rest }
  if (source === '18birdies' || source === 'added') out.source = source
  if (favorite === true) out.favorite = true
  if (unplaced === true) out.unplaced = true
  if (parsUnchecked === true) out.parsUnchecked = true
  if (inRange(historyPar, 27, 90)) out.historyPar = historyPar
  return out
}

/** Pars run 3 to 6 (7 at a rare few courses), and stroke indexes 1 to 18 (27 at some three-nine clubs). */
export const validPar = (v: unknown): v is number => Number.isInteger(v) && inRange(v, 3, 7)
export const validStrokeIndex = (v: unknown): v is number => Number.isInteger(v) && inRange(v, 1, 27)
/** Longer than any hole there is, and shorter than any worth a card. */
export const validYards = (v: unknown): v is number => Number.isInteger(v) && inRange(v, 20, 1200)
const hasBadPar = (c: Course) => c.nines.some((n) => n.holes.some((h) => !validPar(h.par)))

const HAZARD_KINDS: HazardKind[] = ['water', 'bunker', 'trees', 'ob']
/** More than any hole has; a file with more is damaged. */
export const MAX_HAZARDS = 40

function cleanHazard(z: unknown): Hazard | undefined {
  if (!isObj(z) || typeof z.id !== 'string' || z.id.length > 80 || !HAZARD_KINDS.includes(z.kind as HazardKind) || !isLngLat(z.a)) return undefined
  const h: Hazard = { id: z.id, kind: z.kind as HazardKind, a: z.a as LngLat }
  if (isLngLat(z.b)) h.b = z.b as LngLat
  return h
}

/** Keeps a hole's good parts: a hole from before hazards existed has none. */
function cleanHole(h: Hole): Hole {
  const { hazards, fairway, tee, handicap, yards, fromOsm, ...rest } = h
  const green: Hole['green'] = {}
  for (const k of ['front', 'middle', 'back'] as const) if (isLngLat(h.green?.[k])) green[k] = h.green[k]
  const out: Hole = { ...rest, green }
  // Clearing a box in an earlier version saved a 0: that's a blank, not a value.
  if (validPar(h.par)) out.par = h.par
  else out.par = 4
  if (validStrokeIndex(handicap)) out.handicap = handicap
  if (isObj(yards)) out.yards = Object.fromEntries(Object.entries(yards).filter(([t, y]) => t.length <= 40 && validYards(y))) as Record<string, number>
  if (fromOsm === true) out.fromOsm = true
  if (isLngLat(tee)) out.tee = tee
  if (isLngLat(fairway)) out.fairway = fairway
  if (Array.isArray(hazards)) {
    const seen = new Set<string>()
    const ok = hazards
      .slice(0, MAX_HAZARDS)
      .map(cleanHazard)
      .filter((z): z is Hazard => Boolean(z) && !seen.has(z!.id) && Boolean(seen.add(z!.id)))
    if (ok.length) out.hazards = ok
  }
  return out
}

/** 9-hole Course Ratings run about 27 to 40; Slope 55 to 155 by the rules. */
export function validTeeRating(v: unknown): v is TeeRating {
  return isObj(v) && inRange(v.rating, 25, 45) && inRange(v.slope, 55, 155)
}

/** Keeps a nine's ratings only where they look right. */
function cleanNine(n: Nine): Nine {
  const { ratings, ...rest } = n
  if (!isObj(ratings)) return rest
  // An empty record is kept: it means the golfer cleared them on purpose.
  const ok = Object.entries(ratings).filter(([tee, r]) => tee.length <= 40 && validTeeRating(r))
  return { ...rest, ratings: Object.fromEntries(ok.map(([t, r]) => [t, { rating: r.rating, slope: r.slope }])) }
}

const FAIRWAYS = ['hit', 'left', 'right', 'short', 'long'] as const
const GREENS = ['hit', 'short', 'long', 'noChance'] as const

/**
 * One hole of a saved round: the values the stats use are checked and any
 * that don't make sense are dropped. Anything else saved on the hole is kept.
 */
function cleanScore(v: unknown): HoleScore {
  if (!isObj(v)) return {}
  const { strokes, putts, fairway, green, penalties, firstPutt, upDown, ...rest } = v
  const s: HoleScore = { ...rest }
  if (inRange(strokes, 1, 30) && Number.isInteger(strokes)) s.strokes = strokes
  if (inRange(putts, 0, 30) && Number.isInteger(putts) && (s.strokes === undefined || putts <= s.strokes)) s.putts = putts
  const fw = FAIRWAYS.find((f) => f === fairway)
  if (fw) s.fairway = fw
  const gr = GREENS.find((g) => g === green)
  if (gr) s.green = gr
  if (inRange(penalties, 0, 20) && Number.isInteger(penalties)) s.penalties = penalties
  if (inRange(firstPutt, 0, 200)) s.firstPutt = firstPutt
  if (typeof upDown === 'boolean') s.upDown = upDown
  return s
}

function validRound(r: unknown): r is Round {
  return (
    isObj(r) &&
    typeof r.id === 'string' &&
    typeof r.courseId === 'string' &&
    Array.isArray(r.nineOrder) &&
    Array.isArray(r.scores) &&
    typeof r.startedAt === 'number' &&
    Number.isFinite(r.startedAt)
  )
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const optNum = (v: unknown) => (finite(v) ? v : undefined)

function cleanShot(s: unknown): Shot | undefined {
  if (!isObj(s) || typeof s.id !== 'string' || s.id.length > 80 || typeof s.clubName !== 'string' || !isLngLat(s.from) || !finite(s.at)) return undefined
  if (s.source !== 'app' && s.source !== '18birdies') return undefined
  const shot: Shot = { id: s.id, source: s.source, at: s.at, clubName: s.clubName.slice(0, 40), from: s.from as LngLat }
  if (typeof s.roundId === 'string' && s.roundId.length <= 80) shot.roundId = s.roundId
  if (inRange(s.hole, 0, 27)) shot.hole = s.hole
  if (typeof s.clubId === 'string' && s.clubId.length <= 80) shot.clubId = s.clubId
  if (isLngLat(s.phone)) shot.phone = s.phone as LngLat
  if (isLngLat(s.to)) shot.to = s.to as LngLat
  if (isLngLat(s.aim)) shot.aim = s.aim as LngLat
  if (inRange(s.aimYards, 1, 600)) shot.aimYards = s.aimYards
  if (inRange(s.playsLike, 1, 600)) shot.playsLike = s.playsLike
  if (s.excluded === true) shot.excluded = true
  if (s.excluded === true && s.partial === true) shot.partial = true
  if (isLie(s.lie)) shot.lie = s.lie
  if (isStance(s.stance)) shot.stance = s.stance
  if (inRange(s.fromError, 0, 1000)) shot.fromError = s.fromError
  if (inRange(s.toError, 0, 1000)) shot.toError = s.toError
  if (typeof s.advised === 'string' && s.advised.trim()) shot.advised = s.advised.slice(0, 40)
  if (isObj(s.wind) && inRange(s.wind.mph, 0, 150) && inRange(s.wind.from, 0, 360)) shot.wind = { mph: s.wind.mph, from: s.wind.from }
  if (inRange(s.tempF, -60, 140)) shot.tempF = s.tempF
  return shot
}

const LOG_KIND_IDS = LOG_KINDS.map(([k]) => k)

function cleanLogEntry(v: unknown): LogEntry | undefined {
  if (!isObj(v) || typeof v.id !== 'string' || v.id.length > 80 || typeof v.roundId !== 'string' || v.roundId.length > 80) return undefined
  if (!finite(v.at) || !inRange(v.hole, 1, 27) || !Number.isInteger(v.hole)) return undefined
  const kind = LOG_KIND_IDS.find((k) => k === v.kind) as LogKind | undefined
  if (!kind) return undefined
  const tags = Array.isArray(v.tags) ? [...new Set(v.tags.filter((t): t is LogTag => ALL_TAGS.includes(t as LogTag)))] : []
  const e: LogEntry = { id: v.id, roundId: v.roundId, hole: v.hole, at: v.at, kind, tags }
  if (typeof v.club === 'string' && v.club.trim()) e.club = v.club.slice(0, 40)
  if (typeof v.plan === 'string' && v.plan.trim()) e.plan = v.plan.slice(0, MAX_PLAN)
  if (inRange(v.yards, 0, 500)) e.yards = Math.round(v.yards)
  if (typeof v.note === 'string' && v.note.trim()) e.note = v.note.slice(0, MAX_NOTE)
  if (v.voice === true) e.voice = true
  if (typeof v.shotId === 'string' && v.shotId.length <= 80) e.shotId = v.shotId
  if (typeof v.courseId === 'string' && v.courseId.length <= 120) e.courseId = v.courseId
  if (inRange(v.nine, 0, 26) && Number.isInteger(v.nine)) e.nine = v.nine
  if (inRange(v.holeNumber, 1, 27) && Number.isInteger(v.holeNumber)) e.holeNumber = v.holeNumber
  // A note with nothing in it isn't worth keeping.
  if (!e.tags.length && !e.note && e.yards === undefined && !e.voice) return undefined
  return e
}

/** The others in a round's group: names and strokes that look right, nothing else. */
function cleanGroup(v: unknown, holes: number): GroupPlayer[] | undefined {
  if (!Array.isArray(v)) return undefined
  const seen = new Set<string>()
  const out = v
    .filter((p): p is Record<string, unknown> => isObj(p) && typeof p.id === 'string' && p.id.length <= 80 && typeof p.name === 'string' && p.name.trim().length > 0)
    .filter((p) => !seen.has(p.id as string) && Boolean(seen.add(p.id as string)))
    .slice(0, MAX_GROUP)
    .map((p) => ({
      id: p.id as string,
      name: (p.name as string).trim().slice(0, 30),
      strokes: Array.from({ length: holes }, (_, i) => {
        const n = Array.isArray(p.strokes) ? p.strokes[i] : undefined
        return inRange(n, 1, 30) && Number.isInteger(n) ? n : null
      }),
    }))
  return out.length ? out : undefined
}

/** The scorecard a round was played on. Kept only when every par on it makes sense. */
function cleanCard(v: unknown): RoundCard | undefined {
  if (!isObj(v) || !Array.isArray(v.holes) || !v.holes.length || v.holes.length > 27 || !v.holes.every((h) => isObj(h) && validPar(h.par))) return undefined
  const card: RoundCard = {
    holes: (v.holes as Record<string, unknown>[]).map((h) => ({
      par: h.par as number,
      ...(validStrokeIndex(h.handicap) ? { handicap: h.handicap } : {}),
      ...(validYards(h.yards) ? { yards: h.yards } : {}),
    })),
  }
  if (Array.isArray(v.ratings)) card.ratings = v.ratings.slice(0, 3).map((r) => (validTeeRating(r) ? { rating: r.rating, slope: r.slope } : null))
  return card
}

/** The round as it was before any corrections. Kept only when it's whole. */
function cleanOriginal(v: unknown): RoundOriginal | undefined {
  if (!isObj(v) || typeof v.courseId !== 'string' || !Array.isArray(v.nineOrder) || !Array.isArray(v.scores) || v.scores.length > 27) return undefined
  const scores = Array.from(v.scores, cleanScore)
  const out: RoundOriginal = {
    courseId: v.courseId,
    courseName: typeof v.courseName === 'string' ? v.courseName : '',
    nineOrder: v.nineOrder.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 27),
    tee: typeof v.tee === 'string' ? v.tee.slice(0, 40) : '',
    scores,
    shots: Array.isArray(v.shots) ? v.shots.slice(0, 1000).map(cleanShot).filter((s): s is Shot => Boolean(s)) : [],
  }
  const g = cleanGroup(v.group, scores.length)
  if (g) out.group = g
  const card = cleanCard(v.card)
  if (card) out.card = card
  return out
}

function cleanMiss(m: unknown): MissCounts | undefined {
  if (!isObj(m)) return undefined
  const keys = ['hit', 'left', 'right', 'short', 'long', 'tracked'] as const
  if (!keys.every((k) => inRange(m[k], 0, 27))) return undefined
  return Object.fromEntries(keys.map((k) => [k, m[k]])) as unknown as MissCounts
}

/** The course, nines and tees given to an imported round: all there, or none of it. */
function cleanDetails(v: unknown, holes: number): PastDetails | undefined {
  if (!isObj(v) || typeof v.courseId !== 'string' || v.courseId.length > 120 || typeof v.tee !== 'string' || !v.tee || v.tee.length > 40) return undefined
  if (!Array.isArray(v.nineOrder) || !v.nineOrder.length || v.nineOrder.length > 3 || !v.nineOrder.every((n) => Number.isInteger(n) && n >= 0 && n < 27)) return undefined
  if (v.nineOrder.length * 9 !== holes) return undefined
  const out: PastDetails = { courseId: v.courseId, nineOrder: v.nineOrder as number[], tee: v.tee, addedAt: finite(v.addedAt) ? v.addedAt : 0 }
  if (inRange(v.putts, 1, 150) && Number.isInteger(v.putts)) out.putts = v.putts
  const card = cleanCard(v.card)
  if (card) out.card = card
  return out
}

function cleanPastRound(r: unknown): PastRound | undefined {
  if (!isObj(r) || typeof r.id !== 'string' || r.id.length > 80 || (r.source !== '18birdies' && r.source !== 'file') || !finite(r.at) || !inRange(r.strokes, 0, 300)) return undefined
  if (!Array.isArray(r.holeStrokes) || r.holeStrokes.length > 27 || !r.holeStrokes.every((h) => h === null || inRange(h, 0, 30))) return undefined
  const p: PastRound = {
    id: r.id,
    source: r.source,
    at: r.at,
    courseName: typeof r.courseName === 'string' ? r.courseName.slice(0, 80) : '',
    holeStrokes: r.holeStrokes as (number | null)[],
    strokes: r.strokes,
  }
  const toPar = optNum(r.toPar)
  if (toPar !== undefined) p.toPar = toPar
  const fairways = cleanMiss(r.fairways)
  if (fairways) p.fairways = fairways
  const greens = cleanMiss(r.greens)
  if (greens) p.greens = greens
  // Same limit as the importer.
  if (inRange(r.putts, 0, 150)) p.putts = r.putts
  // Same limits as the importer: it's used as a score differential.
  if (inRange(r.handicap, -10, 60)) p.handicap = r.handicap
  if (finite(r.importedAt) && r.importedAt >= Date.UTC(2015, 0, 1) && r.importedAt <= Date.now() + 86_400_000) p.importedAt = r.importedAt
  const details = cleanDetails(r.details, r.holeStrokes.length)
  if (details) p.details = details
  if (r.separate === true) p.separate = true
  return p
}

function cleanPracticeScore(v: unknown): PracticeScore | undefined {
  if (!isObj(v) || typeof v.id !== 'string' || v.id.length > 80 || typeof v.gameId !== 'string' || !finite(v.at)) return undefined
  const game = GAMES.find((g) => g.id === v.gameId)
  if (!game || !inRange(v.score, 0, game.max) || !Number.isInteger(v.score)) return undefined
  return { id: v.id, gameId: v.gameId, score: v.score, at: v.at }
}

const GOAL_KINDS = ['break', 'best', 'handicap', 'custom'] as const

function cleanGoal(v: unknown): RoundGoal | undefined {
  if (!isObj(v) || !inRange(v.target, 18, 250)) return undefined
  const kind = GOAL_KINDS.find((k) => k === v.kind)
  return kind && { kind, target: Math.round(v.target) }
}

function cleanPins(v: unknown): Record<number, LngLat> | undefined {
  if (!isObj(v)) return undefined
  const kept = Object.entries(v).filter(([k, p]) => /^\d{1,2}$/.test(k) && isLngLat(p))
  return kept.length ? (Object.fromEntries(kept) as Record<number, LngLat>) : undefined
}

function validClub(c: unknown): c is Club {
  return isObj(c) && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.carry === 'number'
}

function cleanClub(c: Club): Club {
  const { kept, ...rest } = c
  const club: Club = { ...rest, enabled: c.enabled !== false }
  if (isObj(kept) && inRange(kept.carry, 0, 400) && inRange(kept.shots, 0, 10000)) {
    club.kept = { carry: kept.carry, shots: kept.shots }
  }
  return club
}

const LISTS = [
  ['courses', 'course'],
  ['rounds', 'round'],
  ['bag', 'club'],
  ['shots', 'shot'],
  ['log', 'Caddy Log'],
  ['history', 'past round'],
  ['practice', 'practice score'],
] as const

/**
 * Builds app data from anything (storage or a backup file), keeping only the
 * parts that look right and filling the rest with defaults, so a damaged or
 * older file can't crash the app. Returns what was dropped, for messages,
 * and which parts of the data it came from.
 */
export function sanitize(input: unknown): { data: AppData; dropped: string[]; damaged: (keyof AppData)[] } {
  const d = defaults()
  const dropped: string[] = []
  const damaged: (keyof AppData)[] = []
  const src = isObj(input) ? input : {}
  const drop = (key: keyof AppData, what: string) => {
    dropped.push(what)
    if (!damaged.includes(key)) damaged.push(key)
  }
  // A whole list that isn't a list any more.
  for (const [key, name] of LISTS) if (src[key] !== undefined && !Array.isArray(src[key])) drop(key, `the ${name} list`)

  if (Array.isArray(src.courses)) {
    const ok = src.courses.filter(validCourse)
    if (ok.length < src.courses.length) drop('courses', `${src.courses.length - ok.length} course(s)`)
    if (ok.length)
      d.courses = ok.map((c) => cleanCourseFlags(hasBadPar(c) ? { ...c, parsUnchecked: true } : c)).map((c) =>
        addMissingStarHillRatings(
          addMissingStarHillNines({ ...c, tees: c.tees.filter((t): t is string => typeof t === 'string' && t.length <= 40 && !BAD_KEYS.has(t)), nines: c.nines.map((n) => cleanNine({ ...n, holes: n.holes.map(cleanHole) })) }),
        ),
      )
  }
  if (Array.isArray(src.rounds)) {
    const ok = src.rounds.filter(validRound)
    if (ok.length < src.rounds.length) drop('rounds', `${src.rounds.length - ok.length} round(s)`)
    const placed = ok.filter((r) => d.courses.some((c) => c.id === r.courseId) || r.finishedAt)
    if (placed.length < ok.length) drop('rounds', `${ok.length - placed.length} unfinished round(s) with no course`)
    d.rounds = placed
      .slice(0, MAX_ROUNDS)
      .map((r) => {
        const { group, original, editedAt, card, goal, quiet, tournament, tournamentLog, pins, ...rest } = r
        const out: Round = {
          ...rest,
          current: typeof r.current === 'number' ? r.current : 0,
          courseName: r.courseName ?? '',
          tee: typeof r.tee === 'string' ? r.tee.slice(0, 40) : '',
          nineOrder: r.nineOrder.filter((n) => Number.isInteger(n) && n >= 0 && n < 27),
          scores: Array.from(r.scores, cleanScore),
        }
        const g = cleanGroup(group, out.scores.length)
        if (g) out.group = g
        if (finite(editedAt)) out.editedAt = editedAt
        const aim = cleanGoal(goal)
        if (aim) out.goal = aim
        if (quiet === true) out.quiet = true
        if (tournament === true) out.tournament = true
        const switches = Array.isArray(tournamentLog) ? tournamentLog.slice(0, 60).filter((x) => x && Number.isInteger(x.hole) && x.hole >= 1 && x.hole <= out.scores.length && typeof x.on === 'boolean') : []
        if (switches.length) out.tournamentLog = switches.map(({ hole, on }) => ({ hole, on }))
        const flags = cleanPins(pins)
        if (flags) out.pins = flags
        const kept = cleanCard(card)
        if (kept) out.card = kept
        const o = cleanOriginal(original)
        if (o) out.original = o
        return out
      })
  }
  if (Array.isArray(src.bag)) {
    const ok = src.bag.filter(validClub).map(cleanClub)
    if (ok.length < src.bag.length) drop('bag', `${src.bag.length - ok.length} club(s)`)
    if (ok.length) d.bag = ok
  }
  if (Array.isArray(src.shots)) {
    const ok = src.shots.slice(0, MAX_SHOTS).map(cleanShot).filter((s): s is Shot => Boolean(s))
    if (ok.length < src.shots.length) drop('shots', `${src.shots.length - ok.length} shot(s)`)
    d.shots = ok
  }
  if (Array.isArray(src.log)) {
    const ok = src.log.slice(0, MAX_LOG).map(cleanLogEntry).filter((e): e is LogEntry => Boolean(e))
    if (ok.length < src.log.length) drop('log', `${src.log.length - ok.length} Caddy Log note(s)`)
    d.log = ok
  }
  if (Array.isArray(src.history)) {
    const ok = src.history.slice(0, MAX_HISTORY).map(cleanPastRound).filter((r): r is PastRound => Boolean(r))
    if (ok.length < src.history.length) drop('history', `${src.history.length - ok.length} past round(s)`)
    d.history = ok
  }
  if (Array.isArray(src.practice)) {
    const ok = src.practice.slice(0, GAMES.length * MAX_SCORES_PER_GAME).map(cleanPracticeScore).filter((p): p is PracticeScore => Boolean(p))
    if (ok.length < src.practice.length) drop('practice', `${src.practice.length - ok.length} practice score(s)`)
    d.practice = ok
  }
  if (isObj(src.settings)) {
    const s = src.settings
    d.settings = {
      units: s.units === 'meters' ? 'meters' : 'yards',
      keepScreenOn: s.keepScreenOn !== false,
      imagery: s.imagery === 'usgs' ? 'usgs' : 'esri',
      // Added in phase 2: missing from older saves, so default to on.
      useWind: s.useWind !== false,
      useElevation: s.useElevation !== false,
      useTemperature: s.useTemperature !== false,
      // Added with dark mode: older saves follow the phone.
      landingArea: s.landingArea !== false,
      zoomGreen: s.zoomGreen !== false,
      appearance: s.appearance === 'light' || s.appearance === 'dark' ? s.appearance : 'auto',
    }
    if (s.coachTips === 'few' || s.coachTips === 'off') d.settings.coachTips = s.coachTips
    if (s.batterySaver === true) d.settings.batterySaver = true
    if (s.setupDone === true) d.settings.setupDone = true
    if (isScheme(s.scheme) && s.scheme !== 'green') d.settings.scheme = s.scheme
    const called = cleanCaddyName(s.caddyName)
    if (called) d.settings.caddyName = called
    if (s.brief === true) d.settings.brief = true
    if (s.bigYards === 'front' || s.bigYards === 'back') d.settings.bigYards = s.bigYards
    if (isPersona(s.persona)) d.settings.persona = s.persona
    if (s.practiceLevel === 'easier' || s.practiceLevel === 'harder') d.settings.practiceLevel = s.practiceLevel
    if (inRange(s.approachYards, 40, 200)) d.settings.approachYards = Math.round(s.approachYards)
    if (typeof s.lastBackupAt === 'number' && Number.isFinite(s.lastBackupAt)) d.settings.lastBackupAt = s.lastBackupAt
    if (typeof s.lastBackupSig === 'string') d.settings.lastBackupSig = s.lastBackupSig
  }
  // Every course in your imported rounds goes in the course list, including
  // for rounds imported before the list did this.
  d.courses = addPlayedCourses(d.courses, d.history, d.shots)
  if (typeof src.activeRoundId === 'string' && d.rounds.some((r) => r.id === src.activeRoundId && !r.finishedAt)) {
    d.activeRoundId = src.activeRoundId
  }
  return { data: d, dropped, damaged }
}
