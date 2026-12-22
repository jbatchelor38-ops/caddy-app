import { defaultBag } from '../domain/bag'
import { STAR_HILL_ID } from '../data/starHill'
import type { AppData } from './data'

/**
 * Nobody has used this copy of the app yet, so there is nothing a welcome could
 * get in the way of or change. Once it's `started`, saving the clubs doesn't end it.
 */
export function needsSetup(d: AppData, started = false): boolean {
  if (d.settings.setupDone || d.settings.lastBackupAt) return false
  if (d.rounds.length || d.history.length || d.shots.length || d.log.length || d.practice.length) return false
  if (d.courses.some((c) => c.id !== STAR_HILL_ID)) return false
  if (started) return true
  const usual = defaultBag()
  return d.bag.length === usual.length && d.bag.every((c, i) => c.name === usual[i].name && c.carry === usual[i].carry && c.enabled)
}
