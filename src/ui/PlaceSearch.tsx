import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { findCourse, nearbyCourses } from '../data/findCourse'
import type { PlaceMatch } from '../data/findCourse'
import type { LngLat } from '../domain/types'
import { currentPosition } from '../platform/location'
import { useStore } from '../state/store'
import { awayText } from './format'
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
  onPick: (p: PlaceMatch) => void
  /** More buttons beside Search. */
  children?: ReactNode
}) {
  const { data } = useStore()
  const [query, setQuery] = useState(initial)
  const [results, setResults] = useState<PlaceMatch[]>([])
  const [from, setFrom] = useState<LngLat>()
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
      setFrom(undefined)
      const found = await findCourse(query, signal)
      if (signal.aborted) return ''
      setResults(found)
      return found.length === 0
        ? 'Nothing found. Try a shorter name or add the town, like "Pinecrest Golf Rockville".'
        : found.some((p) => p.golf)
          ? 'Tap the right one.'
          : 'No golf course by that name, but these places came up. Tap one only if it is the course.'
    })

  const near = () =>
    void run('near', async (signal) => {
      setMsg('Finding where you are…')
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
      setFrom(here)
      setResults(found)
      return found.length ? 'Nearest first, in a straight line.' : 'OpenStreetMap shows no named golf courses within about 25 miles. Search by name, or enter it yourself.'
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
            ? 'Search sends only the words you type to OpenStreetMap. Courses Near Me sends where you are, rounded to about half a mile.'
            : "Search sends only the name to OpenStreetMap's place search. Use Where I Am when you're at the course.")}
      </p>
      {results.length > 0 && (
        <>
          <div className="group">
            {results.map((p) => (
              <button key={`${p.center[0]},${p.center[1]}`} className="row-item link" onClick={() => onPick(p)}>
                <span className="stack">
                  <span>{p.name}</span>
                  <span className="secondary small">
                    {[from ? awayText(from, p.center, data.settings.units) : p.golf ? 'Golf course' : 'Not marked as a golf course', p.where, tag?.(p)].filter(Boolean).join(' · ')}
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
