import { createStorage } from './storage'

/**
 * Copies kept beside the app's own data, under their own keys, so a step
 * that replaces things can be taken back and a damaged item is never just
 * thrown away.
 */
const storage = createStorage()
const SAFETY = 'safety-copy'
const SET_ASIDE = 'set-aside'
/** Keep the newest few: enough to recover from, without filling the phone. */
const MAX_SET_ASIDE = 5

export interface SafetyCopy {
  at: number
  data: unknown
}

/** Everything as it was just before a restore. Throws if it can't be saved, so the restore can stop. */
export const saveSafetyCopy = (data: unknown, at = Date.now()) => storage.set<SafetyCopy>(SAFETY, { at, data })

export async function loadSafetyCopy(): Promise<SafetyCopy | undefined> {
  const c = await storage.get<SafetyCopy>(SAFETY).catch(() => undefined)
  return c && typeof c.at === 'number' && typeof c.data === 'object' && c.data !== null ? c : undefined
}

export interface SetAside {
  at: number
  /** In words, e.g. "2 round(s)". */
  dropped: string[]
  /** The saved lists that had damaged items, exactly as they were. */
  raw: Record<string, unknown>
}

export async function loadSetAside(): Promise<SetAside[]> {
  const v = await storage.get<SetAside[]>(SET_ASIDE).catch(() => undefined)
  return Array.isArray(v) ? v : []
}

export async function addSetAside(item: SetAside): Promise<void> {
  const old = await storage.get<SetAside[]>(SET_ASIDE)
  await storage.set(SET_ASIDE, [...(Array.isArray(old) ? old : []), item].slice(-MAX_SET_ASIDE))
}
