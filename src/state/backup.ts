import { defaultBag } from '../domain/bag'
import type { AppData } from './data'

export const BACKUP_APP = 'caddy'
export const BACKUP_VERSION = 1
/** How long changed data can go without a backup before the app nudges. */
export const NUDGE_AFTER_MS = 7 * 24 * 60 * 60 * 1000

export function backupJson(data: AppData): string {
  return JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, savedAt: new Date().toISOString(), data }, null, 1)
}

export function backupFileName(now = new Date()): string {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return `caddy-backup-${d}.json`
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
  const shots = data.shots.map((s) => [s.id, s.to, s.excluded])
  const history = data.history.map((h) => h.id)
  // Left out while empty, so a backup saved before shots existed still matches.
  const parts: unknown[] = [maps, bag, rounds]
  if (shots.length || history.length) parts.push(shots, history)
  return hash(JSON.stringify(parts))
}

/** True when the user has made anything of their own worth backing up. */
export function hasUserData(data: AppData): boolean {
  const mapped = data.courses.some((c) =>
    c.nines.some((n) => n.holes.some((h) => h.tee || h.green.front || h.green.middle || h.green.back)),
  )
  const sameBag = JSON.stringify(data.bag.map((c) => [c.name, c.carry])) === JSON.stringify(defaultBag().map((c) => [c.name, c.carry]))
  return mapped || !sameBag || data.rounds.some((r) => r.finishedAt) || data.shots.length > 0 || data.history.length > 0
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
