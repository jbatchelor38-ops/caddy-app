import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { starHillCourse } from '../data/starHill'
import { defaultBag } from '../domain/bag'
import type { Club, Course, Round, Settings } from '../domain/types'
import { createStorage, requestPersistence } from '../platform/storage'

const storage = createStorage()

export interface AppData {
  courses: Course[]
  rounds: Round[]
  bag: Club[]
  settings: Settings
  activeRoundId?: string
}

const DEFAULT_SETTINGS: Settings = { units: 'yards', keepScreenOn: true, imagery: 'esri' }

function defaults(): AppData {
  return {
    courses: [starHillCourse()],
    rounds: [],
    bag: defaultBag(),
    settings: DEFAULT_SETTINGS,
  }
}

const KEYS = ['courses', 'rounds', 'bag', 'settings', 'activeRoundId'] as const

interface Store {
  data: AppData
  ready: boolean
  update: (fn: (d: AppData) => AppData) => void
}

const StoreContext = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(defaults)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    void (async () => {
      const loaded = defaults()
      for (const key of KEYS) {
        const v = await storage.get(key)
        if (v !== undefined) (loaded as unknown as Record<string, unknown>)[key] = v
      }
      loaded.settings = { ...DEFAULT_SETTINGS, ...loaded.settings }
      setData(loaded)
      setReady(true)
      void requestPersistence()
    })()
  }, [])

  const update = useCallback((fn: (d: AppData) => AppData) => {
    setData((prev) => {
      const next = fn(prev)
      for (const key of KEYS) {
        if (next[key] !== prev[key]) {
          if (next[key] === undefined) void storage.remove(key)
          else void storage.set(key, next[key])
        }
      }
      return next
    })
  }, [])

  const value = useMemo(() => ({ data, ready, update }), [data, ready, update])
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/** Replaces one course by id. */
export function withCourse(d: AppData, course: Course): AppData {
  return { ...d, courses: d.courses.map((c) => (c.id === course.id ? course : c)) }
}

export function withRound(d: AppData, round: Round): AppData {
  return { ...d, rounds: d.rounds.map((r) => (r.id === round.id ? round : r)) }
}
