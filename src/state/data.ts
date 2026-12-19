import { addMissingStarHillNines, starHillCourse } from '../data/starHill'
import { defaultBag } from '../domain/bag'
import type { Club, Course, Round, Settings } from '../domain/types'

export interface AppData {
  courses: Course[]
  rounds: Round[]
  bag: Club[]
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
    settings: DEFAULT_SETTINGS,
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isLngLat = (v: unknown) =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n))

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
        addMissingStarHillNines({ ...c, nines: c.nines.map((n) => ({ ...n, holes: n.holes.map((h) => ({ ...h, green: h.green ?? {} })) })) }),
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
