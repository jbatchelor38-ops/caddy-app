import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { findCourse, nearbyCourses } from '../data/findCourse'
import type { PlaceMatch } from '../data/findCourse'
import type { LngLat } from '../domain/types'
import { currentPosition, roughPosition } from '../platform/location'
import { homeCourse } from '../state/forecast'
import { useStore } from '../state/store'
import { distanceFrom } from './format'
import { ChevronRight } from './icons'

/**
 * Looks for a golf course on the map, by name or around you. Both run only
 * when tapped, and nothing is picked until you tap a result.
 */
export function PlaceSearch({ initial = '', label, nearby, tag, onPick, children }: {
  initial?: string
  label: string
  /** Offer Courses Near Me. */
  nearby?: boolean
  /** A word about a result, such as "In your courses". */
  tag?: (p: PlaceMatch) => string | undefined
  /** The result tapped, and the words that found it. */
  onPick: (p: PlaceMatch, searched: string) => void
  /** More buttons beside Search. */
  children?: ReactNode
}) {
  const { data } = useStore()
  const home = useMemo(() => homeCourse(data)?.center, [data])
  const [query, setQuery] = useState(initial)
  const [results, setResults] = useState<PlaceMatch[]>([])
  const [searched, setSearched] = useState('')
  // Where the miles on each row count from: you, or a named place when location is off.
  const [from, setFrom] = useState<{ at: LngLat; who: string }>()
  const [busy, setBusy] = useState<'name' | 'near'>()
  const [msg, setMsg] = useState('')
  const abort = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => abort.current?.abort(), [])

  const run = async (kind: 'name' | 'near', work: (signal: AbortSignal) => Promise<string>) => {
    if (busy) return
    const ctl = new AbortController()
    abort.current = ctl
    setBusy(kind)
    setResults([])
    try {
      const said = await work(ctl.signal)
      if (!ctl.signal.aborted) setMsg(said)
    } catch (e) {
      if (!ctl.signal.aborted) setMsg((e as Error).message)
    } finally {
      if (!ctl.signal.aborted) setBusy(undefined)
    }
  }

  const search = () =>
    query.trim() &&
    void run('name', async (signal) => {
      setMsg('Searching…')
      setSearched(query)
      setFrom(undefined)
      // Nearest to where you are now, which may be far from home. Home stands in when location is off.
      const here = await roughPosition()
      if (signal.aborted) return ''
      const { places: found, town, guessed } = await findCourse(query, here ?? home, signal)
      if (signal.aborted) return ''
      setFrom(here ? { at: here, who: 'you' } : town ? { at: town.center, who: town.name } : home ? { at: home, who: 'your home course' } : undefined)
      setResults(found)
      if (town) {
        const place = [town.name, town.where].filter(Boolean).join(', ')
        const unnamed = found.some((p) => p.unnamed) ? ' Some have no name on the map, so check the street.' : ''
        const order = here ? `closest to ${town.name} first. Miles are from you` : `closest first. Your location isn\u2019t available, so miles are from ${town.name}`
        if (found.length) return guessed ? `The map has no \u201c${query.trim()}\u201d near there, so here are the golf courses around ${place}, ${order}.${unnamed}` : `Golf courses around ${place}, ${order}.${unnamed}`
        return `OpenStreetMap shows no golf courses within about 25 miles of ${place}. You can enter it yourself.`
      }
      return found.length === 0
        ? 'Nothing found. Try a shorter name or add the town, like "Pinecrest Golf Rockville".'
        : found.some((p) => p.golf)
          ? `${here || !home || found.length < 2 ? '' : 'Your location isn\u2019t available, so these start near your home course. '}Tap the right one. Not here? Search for its town to see every course around it.`
          : 'No golf course by that name, but these places came up. Tap one only if it is the course.'
    })

  const near = () =>
    void run('near', async (signal) => {
      setMsg('Finding where you are…')
      setSearched('')
      let here: LngLat
      try {
        here = await currentPosition()
      } catch (e) {
        throw new Error(`${(e as Error).message} You can still search by name.`, { cause: e })
      }
      if (signal.aborted) return ''
      setMsg('Looking for courses near you…')
      const found = await nearbyCourses(here, signal)
      if (signal.aborted) return ''
      setFrom({ at: here, who: 'you' })
      setResults(found)
      return found.length ? `Nearest first, in a straight line.${found.some((p) => p.unnamed) ? ' Some have no name on the map, so check the street.' : ''}` : 'OpenStreetMap shows no golf courses within about 25 miles. Search by name, or enter it yourself.'
    })

  return (
    <>
      <div className="group">
        <label className="row-item">
          <span>{label}</span>
          <input
            value={query}
            maxLength={120}
            enterKeyHint="search"
            placeholder="Course or Town"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur()
                search()
              }
            }}
          />
        </label>
      </div>
      <div className="btn-row">
        <button className={busy === 'name' ? 'btn-filled busy' : 'btn-filled'} disabled={Boolean(busy) || !query.trim()} onClick={search}>
          {busy === 'name' ? 'Searching…' : 'Search'}
        </button>
        {nearby && (
          <button className={busy === 'near' ? 'btn-tinted busy' : 'btn-tinted'} disabled={Boolean(busy)} onClick={near}>
            {busy === 'near' ? 'Looking…' : 'Courses Near Me'}
          </button>
        )}
        {children}
      </div>
      <p className="footnote" role="status" aria-live="polite">
        {msg ||
          (nearby
            ? 'Search sends the words you type to OpenStreetMap, and roughly which state you\u2019re in (your home course\u2019s if location is off), so nearby courses come first. Courses Near Me sends where you are, rounded to about half a mile.'
            : "Search sends the name to OpenStreetMap's place search, and roughly which state you\u2019re in (your home course\u2019s if location is off). Use Where I Am when you're at the course.")}
      </p>
      {results.length > 0 && (
        <>
          <div className="group">
            {results.map((p) => (
              <button key={`${p.center[0]},${p.center[1]}`} className="row-item link" onClick={() => onPick(p, searched)}>
                <span className="stack">
                  <span>{p.name}</span>
                  <span className="secondary small">
                    {[from ? distanceFrom(from.at, p.center, data.settings.units, from.who) : '', p.golf ? '' : 'Not marked as a golf course', p.where, tag?.(p)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
          <p className="footnote">Map data © OpenStreetMap contributors (ODbL).</p>
        </>
      )}
    </>
  )
}
