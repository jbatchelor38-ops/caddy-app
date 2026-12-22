import { defaultBag } from '../domain/bag'
import type { Course } from '../domain/types'
import { sanitize } from './data'
import type { AppData } from './data'
import { holeMapped, isBuiltInMap, mappedHoleCount } from './maps'

export const BACKUP_APP = 'caddy'
/** A file with only course maps and scorecards. Its own name, so an older app can't mistake it for a full backup. */
export const COURSES_APP = 'caddy-courses'
export const BACKUP_VERSION = 1
/** Far bigger than any real backup. */
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024
/** How long changed data can go without a backup before the app nudges. */
export const NUDGE_AFTER_MS = 7 * 24 * 60 * 60 * 1000

export function backupJson(data: AppData): string {
  return JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, savedAt: new Date().toISOString(), check: hash(JSON.stringify(data)), data }, null, 1)
}

/**
 * Only the mapped courses: names, pars, yardages, ratings and map points.
 * Nothing about you: no rounds, clubs, shots, notes or settings, and not the
 * par worked out from your own scores.
 */
export function coursesJson(data: AppData, onlyId?: string): string {
  const courses = data.courses
    .filter((c) => mappedHoleCount(c) > 0 && (!onlyId || c.id === onlyId))
    .map(({ id, name, center, nines, tees, updatedAt, parsUnchecked }): Course => ({ id, name, center, nines, tees, updatedAt, ...(parsUnchecked ? { parsUnchecked } : {}) }))
  const body = { courses }
  return JSON.stringify({ app: COURSES_APP, version: BACKUP_VERSION, savedAt: new Date().toISOString(), check: hash(JSON.stringify(body)), data: body }, null, 1)
}

export interface ReadBackup {
  /** Everything, or only course maps. */
  kind: 'full' | 'courses'
  data: AppData
  /** When the file was made, if it says. */
  savedAt?: number
  /** Things to say before using it: damaged parts, a changed file. */
  warnings: string[]
}

/**
 * Checks a backup file from top to bottom before any of it is used. Throws
 * with plain words when it isn't safe to use at all, so a wrong, cut-off or
 * empty file can never replace what's on the phone.
 */
export function parseBackup(text: string): ReadBackup {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error('it is damaged or only part of it was saved. Try another copy.')
  }
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  if (!isObj(file) || (file.app !== BACKUP_APP && file.app !== COURSES_APP)) throw new Error("it isn't a Caddy backup.")
  if (typeof file.version === 'number' && file.version > BACKUP_VERSION) {
    throw new Error('it was made by a newer version of Caddy. Update the app, then try again.')
  }
  const kind = file.app === COURSES_APP ? 'courses' : 'full'
  const src = file.data
  // Every full backup ever made has these three lists, and there is always a course.
  const need = kind === 'full' ? (['courses', 'rounds', 'bag'] as const) : (['courses'] as const)
  if (!isObj(src) || need.some((k) => !Array.isArray(src[k])) || !(src.courses as unknown[]).length) {
    throw new Error('parts of it are missing or empty. Try another copy.')
  }
  const { data, dropped } = sanitize(src)
  // The checks above fill in the app's starter courses when none can be read.
  const idsOf = (list: unknown[]) => new Set(list.map((x) => (isObj(x) ? x.id : undefined)))
  const survived = (k: 'courses' | 'rounds') => {
    const list = src[k] as unknown[]
    return !list.length || (data[k] as { id: string }[]).some((x) => idsOf(list).has(x.id))
  }
  if (!survived('courses') || (kind === 'full' && !survived('rounds'))) throw new Error("its contents can't be read. Try another copy.")
  const warnings: string[] = []
  if (typeof file.check === 'string' && file.check !== hash(JSON.stringify(src))) warnings.push('This file was changed after it was saved, so look over the numbers.')
  if (dropped.length) warnings.push(`Leaves out damaged parts: ${dropped.join(', ')}.`)
  const at = typeof file.savedAt === 'string' ? Date.parse(file.savedAt) : NaN
  return { kind, data, savedAt: Number.isFinite(at) ? at : undefined, warnings }
}

/** What's in some app data, counted the same way for the phone and a backup. */
export function dataCounts(d: AppData): { name: string; n: number }[] {
  return [
    { name: 'Mapped holes', n: d.courses.reduce((n, c) => n + c.nines.reduce((m, x) => m + x.holes.filter(holeMapped).length, 0), 0) },
    { name: 'Rounds played here', n: d.rounds.filter((r) => r.finishedAt).length },
    { name: '18Birdies rounds', n: d.history.length },
    { name: 'Shots', n: d.shots.length },
    { name: 'Caddy Log notes', n: d.log.length },
    { name: 'Practice scores', n: d.practice.length },
    { name: 'Clubs', n: d.bag.length },
  ]
}

/** A backup's data, ready to become the phone's: the backup date is the file's own, not today's. */
export function restoredData(b: ReadBackup): AppData {
  const { lastBackupAt: _at, lastBackupSig: _sig, ...settings } = b.data.settings
  return {
    ...b.data,
    settings: b.savedAt ? { ...settings, lastBackupAt: b.savedAt, lastBackupSig: userDataSignature(b.data) } : settings,
  }
}

export function backupFileName(now = new Date(), name = 'caddy-backup'): string {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return `${name}-${d}.json`
}

/**
 * A short fingerprint of the things only the user can make, and would hate
 * to lose: mapped tees and greens, club distances, and finished rounds.
 * Scorecard text that ships with the app isn't part of it.
 */
export function userDataSignature(data: AppData): string {
  const maps = data.courses.flatMap((c) =>
    c.nines.flatMap((n, ni) => n.holes.map((h, hi) => [c.id, ni, hi, h.tee, h.green.front, h.green.middle, h.green.back])),
  )
  const bag = data.bag.map((c) => [c.name, c.carry, c.enabled])
  const rounds = data.rounds.filter((r) => r.finishedAt).map((r) => [r.id, r.finishedAt])
  const shots = data.shots.map((s) => [s.id, s.to, s.excluded, ...(s.lie || s.stance || s.partial ? [s.lie, s.stance, s.partial] : [])])
  const history = data.history.map((h) => h.id)
  // Hazards and fairway targets, only for holes that have them.
  const extras = data.courses.flatMap((c) =>
    c.nines.flatMap((n, ni) =>
      n.holes
        .filter((h) => h.hazards?.length || h.fairway)
        .map((h) => [c.id, ni, h.number, h.fairway, (h.hazards ?? []).map((z) => [z.id, z.kind, z.a, z.b])]),
    ),
  )
  const log = data.log.map((e) => [e.id, e.tags, e.note, e.yards])
  // Group scores, for finished rounds that have them.
  const groups = data.rounds.filter((r) => r.finishedAt && r.group?.length).map((r) => [r.id, r.group])
  // Left out while empty, so a backup saved before these existed still matches.
  const parts: unknown[] = [maps, bag, rounds]
  if (shots.length || history.length) parts.push(shots, history)
  if (extras.length) parts.push(extras)
  if (log.length || groups.length) parts.push(log, groups)
  if (data.practice.length) parts.push(data.practice.map((p) => p.id))
  const edited = data.rounds.filter((r) => r.finishedAt && r.editedAt).map((r) => [r.id, r.editedAt])
  if (edited.length) parts.push(['edited', edited])
  // Courses you added yourself: their names and scorecards.
  const added = data.courses.filter((c) => c.source === 'added').map((c) => [c.id, c.name, c.tees, c.nines.map((n) => [n.name, n.ratings, n.holes.map((h) => [h.par, h.handicap, h.yards])])])
  if (added.length) parts.push(['added', added])
  // What you've filled in on imported rounds.
  const filled = data.history.filter((h) => h.details || h.separate).map((h) => [h.id, h.details, h.separate])
  if (filled.length) parts.push(['filled', filled])
  return hash(JSON.stringify(parts))
}

/** True when the user has made anything of their own worth backing up. */
export function hasUserData(data: AppData): boolean {
  // The Star Hill map that comes with the app isn't the user's own work.
  const mapped = data.courses.some((c) => mappedHoleCount(c) > 0 && !isBuiltInMap(c))
  const sameBag = JSON.stringify(data.bag.map((c) => [c.name, c.carry])) === JSON.stringify(defaultBag().map((c) => [c.name, c.carry]))
  return mapped || !sameBag || data.rounds.some((r) => r.finishedAt) || data.shots.length > 0 || data.history.length > 0 || data.log.length > 0 || data.practice.length > 0
}

/** Whether to show the "save a backup" reminder. */
export function backupNudge(data: AppData, now = Date.now()): 'never' | 'stale' | undefined {
  if (!hasUserData(data)) return undefined
  const { lastBackupAt, lastBackupSig } = data.settings
  if (!lastBackupAt) return 'never'
  if (lastBackupSig === userDataSignature(data)) return undefined
  return now - lastBackupAt > NUDGE_AFTER_MS ? 'stale' : undefined
}

function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}
