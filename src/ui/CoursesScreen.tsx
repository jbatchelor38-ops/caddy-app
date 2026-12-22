import { useEffect, useRef, useState } from 'react'
import { findCourse } from '../data/findCourse'
import type { PlaceMatch } from '../data/findCourse'
import { applyOsmHoles, fetchOsmHoles } from '../data/osm'
import { roundsAt } from '../data/playedCourses'
import { currentPosition } from '../platform/location'
import type { Course, LngLat, PastRound, Settings, TeeRating } from '../domain/types'
import { greenMiddle } from '../geo/geo'
import { validPar, validStrokeIndex, validTeeRating } from '../state/data'
import { useStore } from '../state/store'
import { withCourse } from '../state/helpers'
import { lastSaved, saveCourseMaps } from '../platform/offlineMaps'
import { prefetchHoleHeights } from '../state/useCaddy'
import { Backup } from './Backup'
import { Import18 } from './MyGame'
import { VoiceSettings } from './VoiceSettings'
import { ChevronDown, ChevronLeft, ChevronRight } from './icons'

/** Whether Played Before is open, kept while the app is open so opening a course and coming back keeps it. */
let playedOpen = false

export function CoursesScreen({ onBack, initialOpen }: { onBack: () => void; initialOpen?: string }) {
  const { data, update } = useStore()
  const [openId, setOpenId] = useState<string | undefined>(initialOpen)
  const [showPlayed, setShowPlayed] = useState(playedOpen)
  const open = data.courses.find((c) => c.id === openId)
  if (open) return <CourseEditor course={open} onClose={() => setOpenId(undefined)} />

  const setSettings = (patch: Partial<Settings>) =>
    update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))

  // Courses from 18Birdies you haven't started mapping go in their own list.
  const isPlayedOnly = (c: Course) => c.source === '18birdies' && !c.nines.some((n) => n.holes.some((h) => greenMiddle(h.green)))
  const yours = data.courses.filter((c) => !isPlayedOnly(c))
  const played = data.courses.filter(isPlayedOnly)

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Back</button></div>
        <h1 className="large-title">Courses</h1>
        <div className="head-row">
          <div className="chips">
            <span className="chip">{data.courses.length} {data.courses.length === 1 ? 'course' : 'courses'}</span>
            <span className="chip">
              {yours.flatMap((c) => c.nines).filter((n) => n.holes.length > 0 && n.holes.every((h) => greenMiddle(h.green))).length} of {yours.flatMap((c) => c.nines).length} nines ready to play
            </span>
          </div>
        </div>
      </header>
      <CourseRows courses={yours} history={data.history} onOpen={setOpenId} />
      {played.length > 0 && (
        <>
          <CourseRows
            courses={played}
            history={data.history}
            onOpen={setOpenId}
            fold={{
              name: 'Played Before',
              open: showPlayed,
              toggle: () => setShowPlayed((playedOpen = !showPlayed)),
            }}
          />
          <p className="footnote">
            Every course in your 18Birdies rounds. Open one to find it on the map, then map its greens like Star Hill
            to play it with the caddy.
          </p>
        </>
      )}

      <span className="group-label">Settings</span>
      <div className="group">
      <div className="row-item">
        <span>Appearance</span>
        <div className="segmented compact" role="group" aria-label="Appearance">
          {([
            ['light', 'Light'],
            ['dark', 'Dark'],
            ['auto', 'Auto'],
          ] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={data.settings.appearance === v} onClick={() => setSettings({ appearance: v })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <label className="row-item">
        <span>Distances in</span>
        <select value={data.settings.units} onChange={(e) => setSettings({ units: e.target.value as Settings['units'] })}>
          <option value="yards">Yards</option>
          <option value="meters">Meters</option>
        </select>
      </label>
      <label className="row-item">
        <span>Satellite photos</span>
        <select value={data.settings.imagery} onChange={(e) => setSettings({ imagery: e.target.value as Settings['imagery'] })}>
          <option value="esri">Esri (sharper)</option>
          <option value="usgs">USGS (public domain, US only)</option>
        </select>
      </label>
      <label className="row-item">
        <span>Keep screen on during a round</span>
        <span className="switch">
          <input
            type="checkbox"
            checked={data.settings.keepScreenOn}
            onChange={(e) => setSettings({ keepScreenOn: e.target.checked })}
          />
        </span>
      </label>
      </div>
      <p className="footnote">Auto matches your iPhone's light or dark setting. Light is easiest to read in bright sun.</p>

      <span className="group-label">Plays-like distance</span>
      <div className="group">
        {([
          ['useWind', 'Wind'],
          ['useElevation', 'Uphill and downhill'],
          ['useTemperature', 'Temperature'],
        ] as const).map(([key, label]) => (
          <label key={key} className="row-item">
            <span>{label}</span>
            <span className="switch">
              <input type="checkbox" checked={data.settings[key]} onChange={(e) => setSettings({ [key]: e.target.checked })} />
            </span>
          </label>
        ))}
      </div>
      <p className="footnote">
        The caddy adjusts its club pick for these. Wind and temperature come from{' '}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, which is sent only the
        course's location to about 1 km. Ground heights come from the US Geological Survey, which is sent
        the tees, greens and targets it looks up and, for slope, where you're standing to about 10 m. Your
        own spots are never saved.
      </p>

      <VoiceSettings />

      <Import18 />

      <span className="group-label">Backup</span>
      <p className="footnote">
        Your hole maps, clubs and rounds are saved on this phone only. Save a backup to
        Files, iCloud Drive or email now and then, so a cleared browser or a new phone
        doesn't lose them. Voice recordings aren't in the file, only the words from them: they stay on this phone.
      </p>
      <Backup />
    </div>
  )
}

function CourseRows({ courses, history, onOpen, fold }: {
  courses: Course[]
  history: PastRound[]
  onOpen: (id: string) => void
  /** Fold the list into one row that opens it. */
  fold?: { name: string; open: boolean; toggle: () => void }
}) {
  const shown = !fold || fold.open
  return (
    <div className="group">
      {fold && (
        <button className="row-item link fold-row" aria-expanded={fold.open} onClick={fold.toggle}>
          <span className="fold-name">{fold.name}</span>
          <span className="secondary fold-sum">{courses.length} {courses.length === 1 ? 'course' : 'courses'}</span>
          <ChevronDown size={16} className="disclosure" />
        </button>
      )}
      {shown && courses.map((c) => {
        const all = c.nines.flatMap((n) => n.holes)
        const mapped = all.filter((h) => greenMiddle(h.green)).length
        const times = roundsAt(c, history)
        const parts = c.unplaced
          ? ['Not found on the map yet']
          : [c.source === '18birdies' && mapped === 0 ? `${all.length} holes` : c.nines.map((n) => n.name).join(' / '), `${mapped}/${all.length} greens mapped`]
        if (times) parts.unshift(`${times} ${times === 1 ? 'round' : 'rounds'}`)
        return (
          <button key={c.id} className="row-item link" onClick={() => onOpen(c.id)}>
            <span className="stack">
              <span>{c.name}</span>
              <span className="secondary small">{parts.join(' · ')}</span>
            </span>
            <ChevronRight size={16} />
          </button>
        )
      })}
    </div>
  )
}

function CourseEditor({ course, onClose }: { course: Course; onClose: () => void }) {
  const { update } = useStore()
  const [status, setStatus] = useState('')
  const [offline, setOffline] = useState('')
  const [saving, setSaving] = useState(false)
  const abort = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => abort.current?.abort(), [])
  const save = (c: Course) => update((d) => withCourse(d, { ...c, updatedAt: Date.now() }))

  const checkOsm = async (where: Course = course) => {
    setStatus('Checking OpenStreetMap…')
    try {
      const holes = await fetchOsmHoles(where)
      if (holes.length === 0) {
        setStatus('OpenStreetMap has no holes or greens for this course yet. Map them on the Play tab.')
        return
      }
      // Apply to the latest copy, so edits made while this ran are kept.
      let filled = 0
      let pars = 0
      update((d) => {
        const latest = d.courses.find((c) => c.id === course.id) ?? where
        const result = applyOsmHoles(latest, holes)
        filled = result.filled
        pars = result.pars
        return withCourse(d, result.course)
      })
      setStatus(
        `Found ${holes.length} holes. Filled in ${filled} that weren't mapped yet${pars ? ` and ${pars} pars` : ''}. Map data © OpenStreetMap contributors.`,
      )
    } catch (e) {
      setStatus((e as Error).message)
    }
  }

  const saveForNoSignal = async () => {
    if (saving) return
    const ctl = new AbortController()
    abort.current = ctl
    setSaving(true)
    setOffline('Saving map photos… Keep this screen open.')
    try {
      const maps = await saveCourseMaps(course, (done, all) => setOffline(`Saving map photos… ${Math.round((done / all) * 100)}%. Keep this screen open.`), ctl.signal)
      if (ctl.signal.aborted) return
      if (maps.tooBig) {
        setOffline(`That's ${maps.total} photos, far more than one course needs. A tee or green may be mapped in the wrong place.`)
        return
      }
      if (maps.noCache) {
        setOffline("This browser can't store map photos. Open the app from your Home Screen and try again.")
        return
      }
      const heights = await prefetchHoleHeights(course.nines.flatMap((n) => n.holes), ctl.signal, (done, all) =>
        setOffline(`Saving tee and green heights… ${done} of ${all}. Keep this screen open.`),
      )
      if (ctl.signal.aborted) return
      const mapped = course.nines.some((n) => n.holes.some((h) => greenMiddle(h.green)))
      const parts: string[] = []
      if (maps.saved === 0) parts.push("Couldn't reach the map server, so no photos were saved. Try again on Wi-Fi.")
      else if (maps.saved < maps.total) parts.push(`Saved ${maps.saved} of ${maps.total} map photos. Some spots may be blank, so try again on Wi-Fi.`)
      else parts.push(`Saved all ${maps.total} map photos.`)
      if (heights.total > 0) {
        parts.push(
          heights.known === heights.total
            ? 'Slope from the tees and to the greens works with no signal. Slope from mid-fairway still needs signal.'
            : `Saved ${heights.known} of ${heights.total} tee and green heights.`,
        )
      }
      if (!mapped && maps.saved > 0) parts.push('Only the area around the clubhouse is covered. Map the greens, then save again to cover every hole.')
      setOffline(parts.join(' '))
    } catch (e) {
      if (!ctl.signal.aborted) setOffline((e as Error).message)
    } finally {
      if (!ctl.signal.aborted) setSaving(false)
    }
  }

  const [finding, setFinding] = useState(Boolean(course.unplaced))
  const place = (center: LngLat) => {
    const { unplaced: _, ...rest } = course
    const placed: Course = { ...rest, center, updatedAt: Date.now() }
    update((d) => {
      const latest = d.courses.find((c) => c.id === course.id) ?? course
      const { unplaced: __, ...keep } = latest
      return withCourse(d, { ...keep, center, updatedAt: Date.now() })
    })
    setFinding(false)
    // Fill in what OpenStreetMap knows about the holes there.
    void checkOsm(placed)
  }

  const setHoleField = (n: number, h: number, field: 'par' | 'handicap', v: number | undefined) =>
    save({
      ...course,
      nines: course.nines.map((nine, i) =>
        i !== n ? nine : { ...nine, holes: nine.holes.map((x) => (x.number === h ? { ...x, [field]: v } : x)) },
      ),
    })

  const setRating = (n: number, tee: string, field: keyof TeeRating, v: number) =>
    save({
      ...course,
      nines: course.nines.map((nine, i) => {
        if (i !== n) return nine
        const ratings = { ...nine.ratings }
        const r: TeeRating = { ...{ rating: 0, slope: 0 }, ...ratings[tee], [field]: v }
        if (!r.rating && !r.slope) delete ratings[tee]
        else ratings[tee] = r
        return { ...nine, ratings }
      }),
    })

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onClose}><ChevronLeft size={22} /> Courses</button></div>
        <h1 className="large-title">{course.name}</h1>
        <div className="head-row">
          <div className="chips">
            <span className="chip">{course.nines.reduce((n, x) => n + x.holes.length, 0)} holes</span>
            <span className="chip">{course.nines.flatMap((n) => n.holes).filter((h) => greenMiddle(h.green)).length} greens mapped</span>
            {lastSaved(course.id) && <span className="chip">Saved for no signal</span>}
          </div>
        </div>
      </header>
      {course.note && <p className="footnote">{course.note}</p>}
      {finding ? (
        <FindOnMap course={course} onPlace={place} onCancel={course.unplaced ? undefined : () => setFinding(false)} />
      ) : course.source === '18birdies' ? (
        <button className="text-btn" onClick={() => setFinding(true)}>Wrong Spot? Find It Again</button>
      ) : null}
      {course.parsUnchecked && (
        <>
          <p className="footnote">
            The pars below are stand-ins
            {course.historyPar ? `. Your 18Birdies scores say this course is par ${course.historyPar} for ${course.nines.length * 9} holes` : ''}.
            {course.unplaced
              ? ' Once the course is found, OpenStreetMap may fill them in. Or enter them from the club\'s scorecard.'
              : ' Check OpenStreetMap or enter them from the club\'s scorecard, so the caddy plays each hole right.'}
          </p>
          <button className="btn-tinted" onClick={() => save({ ...course, parsUnchecked: undefined })}>These Pars Are Right</button>
        </>
      )}
      {!course.unplaced && (
      <>
      <button className="btn-tinted" onClick={() => void checkOsm()}>Check OpenStreetMap for Hole Maps</button>
      <p className="footnote">Only fills holes you haven't mapped. Map data © OpenStreetMap contributors (ODbL).</p>
      {status && <p className="footnote">{status}</p>}
      <button className={saving ? 'btn-tinted busy' : 'btn-tinted'} disabled={saving} onClick={() => void saveForNoSignal()}>
        {saving ? 'Saving…' : lastSaved(course.id) ? 'Save Again for No Signal' : 'Save for No Signal'}
      </button>
      <p className="footnote" role="status" aria-live="polite">{offline || savedNote(course.id)}</p>
      </>
      )}

      {course.nines.map((nine, n) => (
        <div key={n}>
          <label className="row-item group single">
            <span>Nine {n + 1}</span>
            <input
              value={nine.name}
              onChange={(e) =>
                save({ ...course, nines: course.nines.map((x, i) => (i === n ? { ...x, name: e.target.value } : x)) })
              }
            />
          </label>
          <div className="group table-wrap"><table className="sc edit">
            <tbody>
              <tr className="head">
                <th>Hole</th>
                {nine.holes.map((h) => <th key={h.number}>{h.number}</th>)}
              </tr>
              {(['par', 'handicap'] as const).map((field) => (
                <tr key={field}>
                  <th>{field === 'par' ? 'Par' : 'Hcp'}</th>
                  {nine.holes.map((h) => (
                    <td key={h.number}>
                      <HoleNumber
                        label={`${nine.name} hole ${h.number} ${field}`}
                        value={h[field]}
                        ok={field === 'par' ? validPar : validStrokeIndex}
                        optional={field === 'handicap'}
                        onChange={(v) => setHoleField(n, h.number, field, v)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <th>Map</th>
                {nine.holes.map((h) => (
                  <td key={h.number}>{greenMiddle(h.green) ? '✓' : '·'}</td>
                ))}
              </tr>
            </tbody>
          </table></div>
          <div className="group table-wrap"><table className="sc edit ratings">
            <caption>{nine.name}: 9-hole ratings</caption>
            <thead><tr><th scope="col">Tee</th><th scope="col">Course Rating</th><th scope="col">Slope</th></tr></thead>
            <tbody>
              {course.tees.map((tee) => (
                <tr key={tee}>
                  <th scope="row">{tee}</th>
                  {(['rating', 'slope'] as const).map((field) => (
                    <td key={field}>
                      <input
                        aria-label={`${nine.name} ${tee} tees ${field === 'rating' ? 'course rating' : 'slope'}`}
                        type="number"
                        inputMode={field === 'rating' ? 'decimal' : 'numeric'}
                        step={field === 'rating' ? 0.1 : 1}
                        value={nine.ratings?.[tee]?.[field] || ''}
                        onChange={(e) => setRating(n, tee, field, Number(e.target.value) || 0)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table></div>
          {Object.entries(nine.ratings ?? {}).some(([, r]) => !validTeeRating(r)) && (
            <p className="footnote warn">
              Some {nine.name} ratings won't be used yet: enter this nine's own values, a Course Rating from 25 to 45
              (about half the 18-hole number) and a Slope from 55 to 155, both boxes filled.
            </p>
          )}
        </div>
      ))}
      <p className="footnote">
        Ratings are for this nine alone, men's tees, from a public listing. Two nines add up to the 18-hole
        Course Rating, and their Slopes average to the 18-hole Slope. The handicap uses them.
      </p>
    </div>
  )
}

/**
 * A par or stroke index box. It saves only numbers that make sense, so
 * clearing the box to type a new one never saves a 0 in between. Left empty
 * or wrong, it goes back to the saved number.
 */
function HoleNumber({ label, value, ok, optional, onChange }: {
  label: string
  value?: number
  ok: (v: unknown) => boolean
  /** Can be left blank. */
  optional?: boolean
  onChange: (v: number | undefined) => void
}) {
  const [typing, setTyping] = useState<string | undefined>()
  const bad = typing !== undefined && !(typing === '' ? optional : ok(Number(typing)))
  return (
    <input
      aria-label={label}
      aria-invalid={bad || undefined}
      type="number"
      inputMode="numeric"
      value={typing ?? value ?? ''}
      onChange={(e) => {
        const t = e.target.value
        setTyping(t)
        if (t === '' ? optional : ok(Number(t))) onChange(t === '' ? undefined : Number(t))
      }}
      onBlur={() => setTyping(undefined)}
    />
  )
}

/** Finds where a course from your 18Birdies rounds is: by name in OpenStreetMap, or where you're standing. */
function FindOnMap({ course, onPlace, onCancel }: { course: Course; onPlace: (center: LngLat) => void; onCancel?: () => void }) {
  const [query, setQuery] = useState(course.name)
  const [results, setResults] = useState<PlaceMatch[] | undefined>()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const abort = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => abort.current?.abort(), [])

  const search = async () => {
    if (busy) return
    abort.current?.abort()
    const ctl = new AbortController()
    abort.current = ctl
    setBusy(true)
    setMsg('Searching…')
    try {
      const found = await findCourse(query, ctl.signal)
      if (ctl.signal.aborted) return
      setResults(found)
      setMsg(
        found.length === 0
          ? 'Nothing found. Try a shorter name or add the town, like "Pinecrest Golf Rockville". Or stand on the course and tap Use Where I Am.'
          : found.some((p) => p.golf)
            ? 'Tap the right one.'
            : 'No golf course by that name, but these places came up. Tap one only if it is the course.',
      )
    } catch (e) {
      if (!ctl.signal.aborted) setMsg((e as Error).message)
    } finally {
      if (!ctl.signal.aborted) setBusy(false)
    }
  }

  const here = async () => {
    setMsg('Finding where you are…')
    try {
      onPlace(await currentPosition())
    } catch (e) {
      setMsg((e as Error).message)
    }
  }

  return (
    <>
      <span className="group-label">Find on the Map</span>
      <div className="group">
        <label className="row-item">
          <span>Name</span>
          <input
            value={query}
            maxLength={120}
            enterKeyHint="search"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void search()
            }}
          />
        </label>
        {results?.map((p) => (
          <button key={`${p.center[0]},${p.center[1]}`} className="row-item link" onClick={() => onPlace(p.center)}>
            <span className="stack">
              <span>{p.name}</span>
              <span className="secondary small">{[p.golf ? 'Golf course' : '', p.where].filter(Boolean).join(' · ')}</span>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button className={busy ? 'btn-filled busy' : 'btn-filled'} disabled={busy || !query.trim()} onClick={() => void search()}>
          {busy ? 'Searching…' : 'Search'}
        </button>
        <button className="btn-tinted" onClick={() => void here()}>Use Where I Am</button>
        {onCancel && <button className="btn-tinted" onClick={onCancel}>Cancel</button>}
      </div>
      <p className="footnote" role="status" aria-live="polite">
        {msg || "Search sends only the name to OpenStreetMap's place search. Use Where I Am when you're at the course."}
      </p>
    </>
  )
}

function savedNote(courseId: string): string {
  const s = lastSaved(courseId)
  const base = 'Stores map photos and tee and green heights on this phone for when there is no signal. Best on Wi-Fi, a few MB.'
  if (!s) return base
  const when = new Date(s.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return `Last saved ${when} (${s.saved} of ${s.total} photos). Save again after mapping more holes.`
}
