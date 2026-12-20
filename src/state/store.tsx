import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { createStorage, requestPersistence } from '../platform/storage'
import type { AppData } from './data'
import { defaults, sanitize } from './data'

const storage = createStorage()
const KEYS = ['courses', 'rounds', 'bag', 'shots', 'log', 'history', 'practice', 'settings', 'activeRoundId'] as const

export interface Store {
  data: AppData
  ready: boolean
  /** Set when saved data couldn't be read or a save failed. */
  storageError?: string
  update: (fn: (d: AppData) => AppData) => void
}

export const StoreContext = createContext<Store | null>(null)

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timed out')), ms))])
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(defaults)
  const [ready, setReady] = useState(false)
  const [storageError, setStorageError] = useState<string>()

  useEffect(() => {
    void (async () => {
      try {
        const raw: Record<string, unknown> = {}
        for (const key of KEYS) raw[key] = await withTimeout(storage.get(key), 5000)
        setData(sanitize(raw).data)
      } catch (e) {
        setStorageError(`Couldn't open saved data on this phone (${(e as Error).message}). Starting fresh; nothing was deleted.`)
      }
      setReady(true)
      void requestPersistence()
    })()
  }, [])

  const update = useCallback((fn: (d: AppData) => AppData) => {
    setData((prev) => {
      const next = fn(prev)
      for (const key of KEYS) {
        if (next[key] === prev[key]) continue
        const op = next[key] === undefined ? storage.remove(key) : storage.set(key, next[key])
        op.catch((e: Error) => setStorageError(`Saving failed (${e.message}). Save a backup from the Courses tab.`))
      }
      return next
    })
  }, [])

  const value = useMemo(() => ({ data, ready, storageError, update }), [data, ready, storageError, update])
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}
