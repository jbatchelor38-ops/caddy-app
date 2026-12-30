import { useState } from 'react'
import type { Units } from '../domain/types'

const PREF = 'caddy-big-numbers'

/** Big Numbers instead of the map, remembered so it's still on at the next hole and the next round. */
export function useBigNumbers() {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(PREF) === '1'
    } catch {
      return false
    }
  })
  const set = (next: boolean) => {
    setOn(next)
    try {
      localStorage.setItem(PREF, next ? '1' : '0')
    } catch {
      // Private browsing: it just won't be remembered.
    }
  }
  return [on, set] as const
}

/**
 * The yardage as large as the screen allows, to read from the cart or in
 * the sun. It covers the map and takes the yardage and club over from the
 * hole card, so nothing is on the screen twice. The buttons stay put.
 */
export function BigNumbers({ main, edges, stale, play, units }: {
  main?: number
  edges: { letter: string; yards?: number }[]
  /** GPS isn't sure right now. */
  stale: boolean
  /** The caddy's club, when it has one. */
  play?: string
  units: Units
}) {
  const spoken = main === undefined ? undefined : [`${main} ${units}`, ...edges.map((e) => `${e.letter === 'F' ? 'front' : e.letter === 'B' ? 'back' : 'middle'} ${e.yards ?? 'unknown'}`), stale ? 'GPS is weak' : '', play].filter(Boolean).join(', ')
  return (
    <div className={stale ? 'big-view stale' : 'big-view'} {...(spoken ? { role: 'img', 'aria-label': spoken } : {})}>
      <div className="big-fit">
      <b className="big-main">{main ?? '–'}</b>
      {main === undefined ? <span className="big-note">Yardages show up when you’re on the hole and GPS finds you.</span> : (
        <div className="big-edges">{edges.map((e) => <span key={e.letter}><i>{e.letter}</i>{e.yards ?? '–'}</span>)}</div>
      )}
      {play && <span className="big-play">{play}</span>}
      </div>
    </div>
  )
}
