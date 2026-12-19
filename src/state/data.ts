import { addMissingStarHillNines, starHillCourse } from '../data/starHill'
import { defaultBag } from '../domain/bag'
import type { Club, Course, Hazard, HazardKind, Hole, LngLat, MissCounts, PastRound, Round, Settings, Shot } from '../domain/types'

export interface AppData {
  courses: Course[]
  rounds: Round[]
  bag: Club[]
  /** Shots logged on the course or imported (phase 3). */
  shots: Shot[]
  /** Past rounds imported from another app. */
  history: PastRound[]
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
  appearance: 'auto',
}

export function defaults(): AppData {
  return {
    courses: [starHillCourse()],
    rounds: [],
    bag: defaultBag(),
    shots: [],
    history: [],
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
  const { hazards, fairway, tee, ...rest } = h
  const green: Hole['green'] = {}
  for (const k of ['front', 'middle', 'back'] as const) if (isLngLat(h.green?.[k])) green[k] = h.green[k]
  const out: Hole = { ...rest, green }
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

function validRound(r: unknown): r is Round {
  return (
    isObj(r) &&
    typeof r.id === 'string' &&
    typeof r.courseId === 'string' &&
    Array.isArray(r.nineOrder) &&
    Array.isArray(r.scores) &&
    typeof r.startedAt === 'number'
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
  if (isLngLat(s.to)) shot.to = s.to as LngLat
  if (isLngLat(s.aim)) shot.aim = s.aim as LngLat
  if (inRange(s.aimYards, 1, 600)) shot.aimYards = s.aimYards
  if (inRange(s.playsLike, 1, 600)) shot.playsLike = s.playsLike
  if (s.excluded === true) shot.excluded = true
  return shot
}

function cleanMiss(m: unknown): MissCounts | undefined {
  if (!isObj(m)) return undefined
  const keys = ['hit', 'left', 'right', 'short', 'long', 'tracked'] as const
  if (!keys.every((k) => inRange(m[k], 0, 27))) return undefined
  return Object.fromEntries(keys.map((k) => [k, m[k]])) as unknown as MissCounts
}

function cleanPastRound(r: unknown): PastRound | undefined {
  if (!isObj(r) || typeof r.id !== 'string' || r.id.length > 80 || r.source !== '18birdies' || !finite(r.at) || !inRange(r.strokes, 0, 300)) return undefined
  if (!Array.isArray(r.holeStrokes) || r.holeStrokes.length > 27 || !r.holeStrokes.every((h) => h === null || inRange(h, 0, 30))) return undefined
  const p: PastRound = {
    id: r.id,
    source: '18birdies',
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
  const putts = optNum(r.putts)
  if (putts !== undefined) p.putts = putts
  const handicap = optNum(r.handicap)
  if (handicap !== undefined) p.handicap = handicap
  if (finite(r.importedAt) && r.importedAt >= Date.UTC(2015, 0, 1) && r.importedAt <= Date.now() + 86_400_000) p.importedAt = r.importedAt
  return p
}

function validClub(c: unknown): c is Club {
  return isObj(c) && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.carry === 'number'
}

/**
 * Builds app data from anything (storage or a backup file), keeping only the
 * parts that look right and filling the rest with defaults, so a damaged or
 * older file can't crash the app. Returns what was dropped, for messages.
 */
export function sanitize(input: unknown): { data: AppData; dropped: string[] } {
  const d = defaults()
  const dropped: string[] = []
  const src = isObj(input) ? input : {}

  if (Array.isArray(src.courses)) {
    const ok = src.courses.filter(validCourse)
    if (ok.length < src.courses.length) dropped.push(`${src.courses.length - ok.length} course(s)`)
    if (ok.length)
      d.courses = ok.map((c) =>
        addMissingStarHillNines({ ...c, nines: c.nines.map((n) => ({ ...n, holes: n.holes.map(cleanHole) })) }),
      )
  }
  if (Array.isArray(src.rounds)) {
    const ok = src.rounds.filter(validRound)
    if (ok.length < src.rounds.length) dropped.push(`${src.rounds.length - ok.length} round(s)`)
    d.rounds = ok
      .filter((r) => d.courses.some((c) => c.id === r.courseId) || r.finishedAt)
      .map((r) => ({ ...r, current: typeof r.current === 'number' ? r.current : 0, courseName: r.courseName ?? '' }))
  }
  if (Array.isArray(src.bag)) {
    const ok = src.bag.filter(validClub).map((c) => ({ ...c, enabled: c.enabled !== false }))
    if (ok.length < src.bag.length) dropped.push(`${src.bag.length - ok.length} club(s)`)
    if (ok.length) d.bag = ok
  }
  if (Array.isArray(src.shots)) {
    const ok = src.shots.slice(0, MAX_SHOTS).map(cleanShot).filter((s): s is Shot => Boolean(s))
    if (ok.length < src.shots.length) dropped.push(`${src.shots.length - ok.length} shot(s)`)
    d.shots = ok
  }
  if (Array.isArray(src.history)) {
    const ok = src.history.slice(0, MAX_HISTORY).map(cleanPastRound).filter((r): r is PastRound => Boolean(r))
    if (ok.length < src.history.length) dropped.push(`${src.history.length - ok.length} past round(s)`)
    d.history = ok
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
      appearance: s.appearance === 'light' || s.appearance === 'dark' ? s.appearance : 'auto',
    }
    if (typeof s.lastBackupAt === 'number' && Number.isFinite(s.lastBackupAt)) d.settings.lastBackupAt = s.lastBackupAt
    if (typeof s.lastBackupSig === 'string') d.settings.lastBackupSig = s.lastBackupSig
  }
  if (typeof src.activeRoundId === 'string' && d.rounds.some((r) => r.id === src.activeRoundId && !r.finishedAt)) {
    d.activeRoundId = src.activeRoundId
  }
  return { data: d, dropped }
}
