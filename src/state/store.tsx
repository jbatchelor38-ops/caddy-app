import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { loadVault, saveVault } from '../platform/mapVault'
import { createStorage, requestPersistence } from '../platform/storage'
import type { AppData } from './data'
import { defaults, sanitize } from './data'
import { restoreMaps, vaultOf, withBuiltInStarHill } from './maps'

const storage = createStorage()
const KEYS = ['courses', 'rounds', 'bag', 'shots', 'log', 'history', 'practice', 'settings', 'activeRoundId'] as const
type Key = (typeof KEYS)[number]

export interface Store {
  data: AppData
  ready: boolean
  /** Set when saved data couldn't be read or a save failed. */
  storageError?: string
  /** A one-time note, such as maps brought back from the map vault. */
  notice?: string
  dismissNotice: () => void
  update: (fn: (d: AppData) => AppData) => void
}

export const StoreContext = createContext<Store | null>(null)

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timed out')), ms))])
}

/** Reads one key, trying a second time with longer to wait: a phone just woken or just updated can be slow. */
async function read(key: Key): Promise<unknown> {
  try {
    return await withTimeout(storage.get(key), 5000)
  } catch {
    return await withTimeout(storage.get(key), 15000)
  }
}

function write(key: Key, value: unknown) {
  return value === undefined ? storage.remove(key) : storage.set(key, value)
}

/** Only the vault's copies of courses that pass the same checks as saved data. */
function cleanVaultCourses(courses: AppData['courses']): AppData['courses'] {
  if (!courses.length) return []
  const ids = new Set(courses.map((c) => (c as { id?: unknown }).id))
  return sanitize({ courses }).data.courses.filter((c) => ids.has(c.id))
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(defaults)
  const [ready, setReady] = useState(false)
  const [storageError, setStorageError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  // Keys that couldn't be read are never written: saving the stand-in
  // defaults over them would wipe what's really there.
  const unreadable = useRef(new Set<Key>(KEYS))

  useEffect(() => {
    void (async () => {
      const raw: Record<string, unknown> = {}
      const failed: Key[] = []
      for (const key of KEYS) {
        try {
          raw[key] = await read(key)
        } catch {
          failed.push(key)
        }
      }
      let loaded = sanitize(raw).data
      let restored = 0
      try {
        const vault = await loadVault()
        if (vault) {
          const r = restoreMaps(loaded.courses, cleanVaultCourses(vault.courses))
          if (r.restored) loaded = { ...loaded, courses: r.courses }
          restored += r.restored
        }
      } catch {
        // No vault: carry on with what was saved.
      }
      const built = withBuiltInStarHill(loaded.courses)
      if (built.restored) loaded = { ...loaded, courses: built.courses }
      restored += built.restored

      unreadable.current = new Set(failed)
      if (failed.length) {
        setStorageError(
          "Couldn't open some saved data on this phone. Nothing was deleted, and changes won't be saved over it. Close the app fully and open it again.",
        )
      }
      if (!failed.includes('courses')) {
        // Put brought-back maps in the main save, and refresh the vault so
        // it holds the maps from before this version too.
        if (restored) write('courses', loaded.courses).catch(() => undefined)
        void saveVault(vaultOf(loaded.courses))
      }
      if (restored) setNotice(`Brought back ${restored} mapped hole${restored === 1 ? '' : 's'}.`)
      setData(loaded)
      setReady(true)
      void requestPersistence()
    })()
  }, [])

  const update = useCallback((fn: (d: AppData) => AppData) => {
    setData((prev) => {
      const next = fn(prev)
      for (const key of KEYS) {
        if (next[key] === prev[key] || unreadable.current.has(key)) continue
        write(key, next[key]).catch((e: Error) => setStorageError(`Saving failed (${e.message}). Save a backup from Courses & Settings.`))
      }
      if (next.courses !== prev.courses && !unreadable.current.has('courses')) void saveVault(vaultOf(next.courses))
      return next
    })
  }, [])

  const dismissNotice = useCallback(() => setNotice(undefined), [])
  const value = useMemo(() => ({ data, ready, storageError, notice, dismissNotice, update }), [data, ready, storageError, notice, dismissNotice, update])
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}
