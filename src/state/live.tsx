import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import type { LngLat } from '../domain/types'
import { useLocation } from './useLocation'

type Location = ReturnType<typeof useLocation>

interface Live {
  loc: Location
  /** The spot tapped on the map, shared by the Hole and Caddy tabs. */
  target?: LngLat
  setTarget: (p: LngLat | undefined) => void
}

const LiveContext = createContext<Live | null>(null)

/** GPS and the tapped target, kept while you switch tabs during a round. */
export function LiveProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const loc = useLocation(active)
  const [target, setTarget] = useState<LngLat | undefined>()
  return <LiveContext.Provider value={{ loc, target, setTarget }}>{children}</LiveContext.Provider>
}

export function useLive(): Live {
  const l = useContext(LiveContext)
  if (!l) throw new Error('useLive outside LiveProvider')
  return l
}
