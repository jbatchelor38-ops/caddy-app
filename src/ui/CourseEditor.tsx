import { useEffect, useRef, useState } from 'react'
import { applyOsmHoles, fetchOsmHoles } from '../data/osm'
import { STAR_HILL_ID } from '../data/starHill'
import type { Course, LngLat, Nine, TeeRating } from '../domain/types'
import { greenMiddle } from '../geo/geo'
import { currentPosition } from '../platform/location'
import { lastSaved, saveCourseMaps } from '../platform/offlineMaps'
import { backupFileName, coursesJson } from '../state/backup'
import {
  MAX_NINES,
  MAX_TEES,
  addNine,
  addTee,
  applyCardToPastRounds,
  canDeleteCourse,
  canRemoveNine,
  deleteCourse,
  editCourse,
  placeCourse,
  putCourseBack,
  removeLastNine,
  removeTee,
  renameTee,
  roundsOnOldCard,
  teeNameProblem,
} from '../state/courseLibrary'
import type { AppData } from '../state/data'
import { validPar, validStrokeIndex, validTeeRating, validYards } from '../state/data'
import { withCourse } from '../state/helpers'
import { holeMapStatus, holeMapped, mapStatusLabel, mappedHoleCount, missingOnHole } from '../state/maps'
import { useStore } from '../state/store'
import { prefetchHoleHeights } from '../state/useCaddy'
import { NOT_ALL_HERE } from './Backup'
import { LearnMore } from './LearnMore'
import { PlaceSearch } from './PlaceSearch'
import { shareFile } from './shareFile'
import { ChevronLeft, StarIcon } from './icons'

/** One step that can be taken back while this course is open. */
interface Undo {
  text: string
  back: (d: AppData) => AppData
}

/** Everything about one course: where it is, its maps, scorecard, tees and ratings. */
export function CourseEditor({ course, checkOnOpen, onClose, onDeleted }: {
  course: Course
  /** Just put on the map: look its holes up straight away. */
  checkOnOpen?: boolean
  onClose: () => void
  onDeleted: () => void
}) {
  const { data, incomplete, update } = useStore()
  const [undo, setUndo] = useState<Undo>()
  const [teeMsg, setTeeMsg] = useState('')
  const [newTee, setNewTee] = useState('')
  const [asking, setAsking] = useState<'delete' | 'nine' | 'card'>()
  const [shareMsg, setShareMsg] = useState('')
  const [status, setStatus] = useState('')
  const [offline, setOffline] = useState('')
  const [saving, setSaving] = useState(false)
  const abort = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => {
    document.querySelector('.app main')?.scrollTo(0, 0)
  }, [])
  // Works on the latest copy, so two boxes saved together both count.
  const edit = (change: (c: Course) => Course) => update((d) => editCourse(d, course.id, change))
  /** A bigger change, with a way back. */
  const undoable = (text: string, change: (d: AppData) => AppData) => {
    const back = putCourseBack(data, course.id)
    update(change)
    setUndo({ text, back })
    setAsking(undefined)
  }
  const oldCard = roundsOnOldCard(data, course.id).length
  const editNine = (n: number, change: (x: Nine) => Nine) => edit((c) => ({ ...c, nines: c.nines.map((x, i) => (i === n ? change(x) : x)) }))

  const checkOsm = async (where: Course = course) => {
    setStatus('Checking OpenStreetMap…')
    try {
      const holes = await fetchOsmHoles(where)
      if (holes.length === 0) {
        setStatus('OpenStreetMap has no holes or greens for this course yet. You can map them yourself on the Play tab.')
        return
      }
      // Apply to the latest copy, so edits made while this ran are kept.
      let filled = 0
      let pars = 0
      let unsure = 0
      update((d) => {
        const latest = d.courses.find((c) => c.id === course.id) ?? where
        const result = applyOsmHoles(latest, holes)
        filled = result.filled
        pars = result.pars
        unsure = result.unsure
        return withCourse(d, result.course)
      })
      setStatus(
        `Found ${holes.length} holes. Filled in ${filled} that weren't mapped yet${pars ? ` and ${pars} pars` : ''}.${unsure ? ` ${unsure} hole number${unsure === 1 ? '' : 's'} appear${unsure === 1 ? 's' : ''} on more than one course here, so ${unsure === 1 ? 'that one was' : 'those were'} left for you to map.` : ''}${filled ? ' Look each one over on the map before you trust its yardages.' : ''} Map data © OpenStreetMap contributors.`,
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
    edit((c) => placeCourse(c, center))
    setFinding(false)
    // Fill in what OpenStreetMap knows about the holes there.
    void checkOsm(placeCourse(course, center))
  }
  const [placeMsg, setPlaceMsg] = useState('')
  const here = async () => {
    setPlaceMsg('Finding where you are…')
    try {
      place(await currentPosition())
      setPlaceMsg('')
    } catch (e) {
      setPlaceMsg((e as Error).message)
    }
  }
  const checked = useRef(false)
  useEffect(() => {
    if (!checkOnOpen || checked.current) return
    checked.current = true
    void checkOsm()
    // Once, when the course has just been added.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkOnOpen])

  const setHoleField = (n: number, h: number, field: 'par' | 'handicap', v: number | undefined) =>
    editNine(n, (nine) => ({ ...nine, holes: nine.holes.map((x) => (x.number === h ? { ...x, [field]: v } : x)) }))

  const setYards = (n: number, h: number, tee: string, v: number | undefined) =>
    editNine(n, (nine) => ({
      ...nine,
      holes: nine.holes.map((x) => {
        if (x.number !== h) return x
        const { [tee]: _, ...rest } = x.yards ?? {}
        return { ...x, yards: v === undefined ? rest : { ...rest, [tee]: v } }
      }),
    }))

  const setRating = (n: number, tee: string, field: keyof TeeRating, v: number) =>
    editNine(n, (nine) => {
      const ratings = { ...nine.ratings }
      const rating: TeeRating = { ...{ rating: 0, slope: 0 }, ...ratings[tee], [field]: v }
      if (!rating.rating && !rating.slope) delete ratings[tee]
      else ratings[tee] = rating
      return { ...nine, ratings }
    })

  const rename = (tee: string, name: string) => {
    const problem = teeNameProblem(course, name, tee)
    setTeeMsg(problem ?? '')
    if (!problem && name.trim() !== tee) undoable(`${tee} tees are now ${name.trim()}.`, (d) => renameTee(d, course.id, tee, name))
  }
  const addNewTee = () => {
    const problem = teeNameProblem(course, newTee)
    setTeeMsg(problem ?? '')
    if (problem) return
    edit((c) => addTee(c, newTee))
    setNewTee('')
  }
  const share = async () => {
    if (incomplete) return setShareMsg(NOT_ALL_HERE)
    const name = `caddy-${course.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'course'}`
    const how = await shareFile(new File([coursesJson(data, course.id)], backupFileName(new Date(), name), { type: 'application/json' }), `${course.name} map`)
    setShareMsg(how === 'canceled' ? 'Map not shared.' : 'The file has only this course: its map, pars, yardages and ratings. Nothing about you or your golf.')
  }

  const all = course.nines.flatMap((n) => n.holes.map((h) => ({ nine: n.name, h })))
  const partly = all.filter(({ h }) => holeMapStatus(h) === 'partial')
  const fromOsm = all.filter(({ h }) => h.fromOsm).length
  const mappedAny = mappedHoleCount(course) > 0
  const last = course.nines[course.nines.length - 1]

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onClose}><ChevronLeft size={22} /> Courses</button></div>
        <h1 className="large-title">{course.name}</h1>
        <div className="head-row">
          <div className="chips">
            <span className="chip">{course.nines.reduce((n, x) => n + x.holes.length, 0)} holes</span>
            <span className="chip">{mapStatusLabel(course)}</span>
            {lastSaved(course.id) && <span className="chip">Saved for no signal</span>}
            <button type="button" className={course.favorite ? 'chip fav on' : 'chip fav'} aria-pressed={Boolean(course.favorite)} onClick={() => edit(({ favorite: _, ...c }) => (course.favorite ? c : { ...c, favorite: true }))}>
              <StarIcon size={15} filled={course.favorite} /> Favorite
            </button>
          </div>
        </div>
      </header>
      {undo && (
        <div className="group undo-row" role="status">
          <span>{undo.text}</span>
          <button className="btn-small" onClick={() => { update(undo.back); setUndo(undefined) }}>Undo</button>
        </div>
      )}
      {course.note && <p className="footnote">{course.note}</p>}
      {finding ? (
        <>
          <h2 className="group-label">Find on the Map</h2>
          <PlaceSearch label="Name" initial={course.name} onPick={(p) => place(p.center)}>
            <button className="btn-tinted" onClick={() => void here()}>Use Where I Am</button>
            {!course.unplaced && <button className="btn-tinted" onClick={() => setFinding(false)}>Cancel</button>}
          </PlaceSearch>
          {placeMsg && <p className="footnote" role="status">{placeMsg}</p>}
          {course.unplaced && <p className="footnote">Until then you can still play here and keep score. Yardages, wind and club picks need the course on the map.</p>}
        </>
      ) : course.source ? (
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
          <button className="btn-tinted" onClick={() => edit(({ parsUnchecked: _, ...c }) => c)}>These Pars Are Right</button>
        </>
      )}
      {!course.unplaced && (
      <>
      <button className="btn-tinted" onClick={() => void checkOsm()}>Check OpenStreetMap for Hole Maps</button>
      <p className="footnote">Only fills holes you haven't mapped. Map data © OpenStreetMap contributors (ODbL).</p>
      {status && <p className="footnote" role="status" aria-live="polite">{status}</p>}
      {partly.length > 0 && (
        <LearnMore short={`${partly.length} hole${partly.length === 1 ? ' is' : 's are'} only partly mapped, so some yardages are missing there.`}>
          {partly.map(({ nine, h }) => `${nine} ${h.number} needs ${missingOnHole(h).join(', ')}`).join('. ')}. Add them with the pencil on the Hole tab.
        </LearnMore>
      )}
      {fromOsm > 0 && (
        <p className="footnote">
          {fromOsm} hole{fromOsm === 1 ? '' : 's'} came from OpenStreetMap, which anyone can edit. Look them over on the map; moving a tee or green makes that hole yours.
        </p>
      )}
      <button className={saving ? 'btn-tinted busy' : 'btn-tinted'} disabled={saving} onClick={() => void saveForNoSignal()}>
        {saving ? 'Saving…' : lastSaved(course.id) ? 'Save Again for No Signal' : 'Save for No Signal'}
      </button>
      <p className="footnote" role="status" aria-live="polite">{offline || savedNote(course.id)}</p>
      </>
      )}

      {oldCard > 0 && (asking === 'card' ? (
        <div className="group confirm" role="alert">
          <p>Score {oldCard} past round{oldCard === 1 ? '' : 's'} on the card below? Do this if the old card was wrong, not if the course changed. Strokes stay the same; over and under par, stats and the handicap are worked out again.</p>
          <div className="btn-row">
            <button className="btn-filled" onClick={() => undoable('Past rounds now use this card.', (d) => applyCardToPastRounds(d, course.id))}>Use This Card</button>
            <button className="btn-tinted" onClick={() => setAsking(undefined)}>Cancel</button>
          </div>
        </div>
      ) : (
        <p className="footnote">
          {oldCard} past round{oldCard === 1 ? ' keeps' : 's keep'} the card {oldCard === 1 ? 'it was' : 'they were'} played on.{' '}
          <button type="button" className="inline-link" onClick={() => setAsking('card')}>Use this card for {oldCard === 1 ? 'it' : 'them'} instead</button>
        </p>
      ))}

      {course.nines.map((nine, n) => (
        <div key={n}>
          <label className="row-item group single">
            <span>Nine {n + 1}</span>
            <input
              value={nine.name}
              maxLength={40}
              onChange={(e) => editNine(n, (x) => ({ ...x, name: e.target.value }))}
            />
          </label>
          <div className="group table-wrap"><table className="sc edit holes">
            <caption>{nine.name}: scorecard</caption>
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
              {course.tees.map((tee) => (
                <tr key={tee}>
                  <th scope="row">{tee}</th>
                  {nine.holes.map((h) => (
                    <td key={h.number}>
                      <HoleNumber
                        label={`${nine.name} hole ${h.number} ${tee} yards`}
                        value={h.yards && Object.hasOwn(h.yards, tee) ? h.yards[tee] : undefined}
                        ok={validYards}
                        optional
                        onChange={(v) => setYards(n, h.number, tee, v)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <th>Map</th>
                {nine.holes.map((h) => {
                  const s = holeMapStatus(h)
                  return (
                    <td key={h.number}>
                      <span aria-hidden="true">{s === 'full' ? '✓' : s === 'partial' ? '½' : '·'}</span>
                      <span className="visually-hidden">{s === 'full' ? 'Mapped' : s === 'partial' ? `Partly mapped, needs ${missingOnHole(h).join(', ')}` : 'Not mapped'}</span>
                    </td>
                  )
                })}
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
                      <HoleNumber
                        label={`${nine.name} ${tee} tees ${field === 'rating' ? 'course rating' : 'slope'}`}
                        value={nine.ratings?.[tee]?.[field] || undefined}
                        ok={(v) => typeof v === 'number' && v > 0 && v < 200}
                        optional
                        decimal={field === 'rating'}
                        onChange={(v) => setRating(n, tee, field, v ?? 0)}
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
        Map row: ✓ tee and whole green, ½ partly mapped, · not mapped. Yardages are in yards from the scorecard. Past rounds keep the
        card they were played on.
      </p>
      <p className="footnote">
        Ratings are for one nine alone{course.id === STAR_HILL_ID ? ", men's tees, from a public listing" : ". Copy them from the club's card or the USGA's course rating site"}. Two nines add up to the 18-hole
        Course Rating, and their Slopes average to the 18-hole Slope. The handicap uses them.
      </p>

      <h2 className="group-label">Tees</h2>
      <div className="group">
        {course.tees.map((tee) => (
          <div key={tee} className="row-item tee-row">
            <TeeName tee={tee} onRename={(name) => rename(tee, name)} />
            {course.tees.length > 1 && (
              <button
                type="button"
                className="text-btn shot-delete"
                aria-label={`Remove ${tee} tees`}
                onClick={() => { setTeeMsg(''); undoable(`${tee} tees removed.`, (d) => editCourse(d, course.id, (c) => removeTee(c, tee))) }}
              >Remove</button>
            )}
          </div>
        ))}
        {course.tees.length < MAX_TEES && (
          <div className="row-item tee-row">
            <input
              aria-label="New tees"
              placeholder="Add Tees, Like Green"
              value={newTee}
              maxLength={40}
              enterKeyHint="done"
              onChange={(e) => setNewTee(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addNewTee() }}
            />
            {newTee.trim() && <button type="button" className="text-btn strong" onClick={addNewTee}>Add</button>}
          </div>
        )}
      </div>
      {teeMsg && <p className="footnote warn" role="alert">{teeMsg}</p>}

      <h2 className="group-label">Course</h2>
      <div className="group">
        {course.nines.length < MAX_NINES && (
          <button className="row-item link" onClick={() => undoable('Nine added.', (d) => addNine(d, course.id))}><span>Add Another Nine</span></button>
        )}
        {canRemoveNine(data, course) && (
          <button className="row-item link" onClick={() => setAsking('nine')}><span>Remove Last Nine ({last.name})…</span></button>
        )}
        {mappedAny && <button className="row-item link" onClick={() => void share()}><span>Share This Course Map…</span></button>}
        {canDeleteCourse(data, course) && <button className="row-item destructive" onClick={() => setAsking('delete')}>Delete Course…</button>}
      </div>
      {asking === 'nine' && (
        <div ref={showIt} className="group confirm" role="alert">
          <p>Remove {last.name}{last.holes.some(holeMapped) ? ' and the holes you mapped on it' : ''}? You can undo it while this course is open.</p>
          <div className="btn-row">
            <button className="btn-destructive" onClick={() => undoable(`${last.name} removed.`, (d) => editCourse(d, course.id, removeLastNine))}>Remove Nine</button>
            <button className="btn-tinted" onClick={() => setAsking(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {asking === 'delete' && (
        <div ref={showIt} className="group confirm" role="alert">
          <p>Delete {course.name}{mappedAny ? ', with the holes mapped on it' : ''}? No rounds were played on it.</p>
          <div className="btn-row">
            <button className="btn-destructive" onClick={() => { update((d) => deleteCourse(d, course.id)); onDeleted() }}>Delete Course</button>
            <button className="btn-tinted" onClick={() => setAsking(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {shareMsg && <p key={shareMsg} ref={showIt} className="footnote" role="status">{shareMsg}</p>}
    </div>
  )
}

/** Below the tables, what a button says could open behind the tab bar: bring it into view. */
const showIt = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: 'center' })
}

/** Keeps what's typed until you leave the box, and saves it even if the box goes away first. */
function useTyped(commit: (t: string) => void) {
  const [typing, setTyping] = useState<string>()
  const latest = useRef({ typing, commit })
  useEffect(() => {
    latest.current = { typing, commit }
  })
  const done = () => {
    const { typing: t, commit: save } = latest.current
    if (t === undefined) return
    latest.current.typing = undefined
    setTyping(undefined)
    save(t)
  }
  // Tapping Back on iPhone can close the page without leaving the box.
  useEffect(() => () => {
    const { typing: t, commit: save } = latest.current
    if (t !== undefined) save(t)
  }, [])
  return { typing, setTyping, done }
}

function TeeName({ tee, onRename }: { tee: string; onRename: (name: string) => void }) {
  const { typing, setTyping, done } = useTyped(onRename)
  return (
    <input
      aria-label={`Name of the ${tee} tees`}
      value={typing ?? tee}
      maxLength={40}
      enterKeyHint="done"
      onChange={(e) => setTyping(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onBlur={done}
    />
  )
}

/**
 * A number box on the scorecard. It saves when you leave it, and only a
 * number that makes sense, so half-typed values never reach your rounds.
 * Left empty or wrong, it goes back to the saved number.
 */
function HoleNumber({ label, value, ok, optional, decimal, onChange }: {
  label: string
  value?: number
  ok: (v: unknown) => boolean
  /** Can be left blank. */
  optional?: boolean
  decimal?: boolean
  onChange: (v: number | undefined) => void
}) {
  const good = (t: string) => (t === '' ? Boolean(optional) : ok(Number(t)))
  const { typing, setTyping, done } = useTyped((t) => {
    const v = t === '' ? undefined : Number(t)
    if (good(t) && v !== value) onChange(v)
  })
  return (
    <input
      aria-label={label}
      aria-invalid={(typing !== undefined && !good(typing)) || undefined}
      type="number"
      inputMode={decimal ? 'decimal' : 'numeric'}
      step={decimal ? 0.1 : 1}
      value={typing ?? value ?? ''}
      onChange={(e) => setTyping(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onBlur={done}
    />
  )
}

function savedNote(courseId: string): string {
  const s = lastSaved(courseId)
  const base = 'Stores map photos and tee and green heights on this phone for when there is no signal. Best on Wi-Fi, a few MB.'
  if (!s) return base
  const when = new Date(s.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return `Last saved ${when} (${s.saved} of ${s.total} photos). Save again after mapping more holes.`
}
