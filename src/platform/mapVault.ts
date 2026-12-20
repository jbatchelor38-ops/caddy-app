import { createStore, get, set } from 'idb-keyval'
import type { MapVault } from '../state/maps'
import { readVault } from '../state/maps'

/**
 * Where the map vault lives: its own IndexedDB database, apart from the
 * app's main one, and a second copy in localStorage. Two places, so a
 * problem with one doesn't take the maps with it.
 */
const DB = 'caddy-maps'
const KEY = 'vault'
const LOCAL_KEY = 'caddy-map-vault'

let store: ReturnType<typeof createStore> | undefined
const idb = () => (typeof indexedDB === 'undefined' ? undefined : (store ??= createStore(DB, 'kv')))

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))])
}

/** The newest good copy of the vault, from either place. */
export async function loadVault(): Promise<MapVault | undefined> {
  let fromDb: MapVault | undefined
  try {
    const s = idb()
    if (s) fromDb = readVault(await withTimeout(get(KEY, s), 5000))
  } catch {
    // Fall back to the other copy.
  }
  let fromLocal: MapVault | undefined
  try {
    fromLocal = readVault(JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null'))
  } catch {
    // Fall back to the other copy.
  }
  if (!fromDb) return fromLocal
  if (!fromLocal) return fromDb
  return fromLocal.savedAt > fromDb.savedAt ? fromLocal : fromDb
}

/** Writes the vault to both places. Failures are quiet: the main save reports its own. */
export async function saveVault(v: MapVault): Promise<void> {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(v))
  } catch {
    // Full or blocked: the IndexedDB copy still goes.
  }
  try {
    const s = idb()
    if (s) await set(KEY, v, s)
  } catch {
    // The localStorage copy still went.
  }
}
