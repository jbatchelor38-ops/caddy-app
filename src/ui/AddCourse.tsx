import { useEffect, useRef, useState } from 'react'
import type { PlaceMatch } from '../data/findCourse'
import type { Course, LngLat } from '../domain/types'
import { MAX_NINES, courseHere, editCourse, guessCourse, mergeCourses, maybeCourse, newCourse, placeCourse, sameCourse } from '../state/courseLibrary'
import { useStore } from '../state/store'
import { cantUse, readBackup, useAddMaps } from './Backup'
import { PlaceSearch } from './PlaceSearch'
import { ChevronLeft, ChevronRight } from './icons'

interface Draft {
  name: string
  center?: LngLat
  where?: string
  nines: number
  /** What the map calls a course it has no name for, such as "Unnamed course on Fairway Lane". */
  unnamed?: string
  searched?: string
}

/** Adding a course: found on the map, typed in, or from a file someone shared. */
export function AddCourse({ onBack, onAdded, from = 'Courses' }: { from?: string; onBack: () => void; onAdded: (id: string, checkOsm: boolean) => void }) {
  const { data, update } = useStore()
  const addMaps = useAddMaps()
  const [draft, setDraft] = useState<Draft>()
  const [msg, setMsg] = useState('')
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    document.querySelector('.app main')?.scrollTo(0, 0)
  }, [draft])

  const yours = (p: PlaceMatch) => (p.unnamed ? courseHere(data.courses, p.center) : sameCourse(data.courses, p.name, p.center))
  const pick = (p: PlaceMatch, searched: string) => {
    const mine = yours(p)
    if (!mine) return setDraft({ name: p.unnamed ? '' : p.name, ...(p.unnamed ? { unnamed: p.name, searched } : {}), center: p.center, where: p.where, nines: p.holes ? Math.max(1, Math.round(p.holes / 9)) : 2 })
    onAdded(mine.id, false)
  }

  const add = (d0: Draft) => {
    const course = newCourse(data.courses, d0)
    update((d) => ({ ...d, courses: [...d.courses, course] }))
    onAdded(course.id, Boolean(d0.center))
  }

  const fromFile = async (f: File) => {
    setMsg('')
    try {
      const read = await readBackup(f)
      const before = new Set(data.courses.map((c) => c.id))
      const fresh = mergeCourses(data.courses, read.data.courses).courses.filter((c) => !before.has(c.id))
      const holes = addMaps(read.data)
      if (fresh.length === 1) return onAdded(fresh[0].id, false)
      setMsg(
        holes
          ? `Added ${fresh.length ? `${fresh.length} courses and ` : ''}the maps for ${holes} hole${holes === 1 ? '' : 's'}. Nothing you had mapped was changed.`
          : 'Every hole in that file is already mapped here.',
      )
    } catch (e) {
      setMsg(cantUse(e))
    }
  }

  if (draft) {
    const same = sameCourse(data.courses, draft.name, draft.center)
    // One of yours by name, waiting to be found. Only you know if it's this one.
    const maybe = !same && draft.center
      ? (maybeCourse(data.courses, draft.name) ?? (draft.unnamed && !draft.name.trim() ? guessCourse(data.courses, draft.where ?? '', draft.searched) : undefined))
      : undefined
    const waiting = draft.center ? data.courses.filter((c) => c.unplaced).sort((a, b) => a.name.localeCompare(b.name)) : []
    const place = (id: string) => {
      const at = draft.center!
      update((d) => editCourse(d, id, (c) => placeCourse(c, at)))
      onAdded(id, true)
    }
    return (
      <div className="page">
        <header className="page-head">
          <div className="nav-row"><button className="text-btn" onClick={() => setDraft(undefined)}><ChevronLeft size={22} /> Back</button></div>
          <h1 className="large-title">New Course</h1>
          {(draft.where || draft.unnamed) && <span className="secondary">{[draft.unnamed, draft.where].filter(Boolean).join(', ')}</span>}
        </header>
        {maybe && (
          <div className="group confirm">
            <p>{maybe.name} is already in your courses but isn&rsquo;t on the map yet. Is it this one{draft.where ? `, in ${draft.where}` : ''}?</p>
            <div className="btn-row">
              <button
                className="btn-tinted"
                onClick={() => place(maybe.id)}
              >Yes, Use This Spot</button>
            </div>
          </div>
        )}
        <div className="group">
          <label className="row-item">
            <span>Name</span>
            <input value={draft.name} maxLength={80} placeholder="Course Name" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="row-item">
            <span>Holes</span>
            <select value={draft.nines} onChange={(e) => setDraft({ ...draft, nines: Number(e.target.value) })}>
              {Array.from({ length: MAX_NINES }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n * 9}</option>)}
            </select>
          </label>
        </div>
        {draft.unnamed && <p className="footnote">OpenStreetMap has a golf course here but not its name. Type what it&rsquo;s called{waiting.length ? ', or pick one of yours below' : ''}.</p>}
        {same && <p className="footnote warn">{same.name} is already in your courses. Add this one only if it is a different course.</p>}
        <button className="btn-filled" disabled={!draft.name.trim()} onClick={() => add(draft)}>Add Course</button>
        {waiting.length > 0 && (
          <PickYours courses={waiting} onUse={place} />
        )}
        <p className="footnote">
          Pars start as stand-ins.{' '}
          {draft.center
            ? "The app then checks OpenStreetMap for this course's holes. Whatever it doesn't have, you can enter from the club's scorecard."
            : "Enter the real ones from the club's scorecard on the next screen. You can put the course on the map any time, and keep score without it."}
        </p>
      </div>
    )
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> {from}</button></div>
        <h1 className="large-title">Add a Course</h1>
      </header>
      <PlaceSearch label="Find" nearby tag={(p) => { const mine = yours(p); return mine && (p.unnamed ? `${mine.name}, in your courses` : 'In your courses') }} onPick={pick} />
      <span className="group-label">Other Ways</span>
      <div className="group">
        <button className="row-item link" onClick={() => setDraft({ name: '', nines: 2 })}>
          <span>Enter It Yourself…</span>
          <ChevronRight size={16} />
        </button>
        <button className="row-item link" onClick={() => file.current?.click()}>
          <span>Use a Course Map File…</span>
          <ChevronRight size={16} />
        </button>
      </div>
      <p className="footnote" role="status">{msg || 'A course map file comes from Share This Course Map or Share Course Maps Only in Caddy.'}</p>
      <input
        ref={file}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void fromFile(f)
        }}
      />
    </div>
  )
}

/** Puts a course you already have on the map here, instead of adding it twice. */
function PickYours({ courses, onUse }: { courses: Course[]; onUse: (id: string) => void }) {
  const [id, setId] = useState('')
  const picked = courses.find((c) => c.id === id)
  return (
    <>
      <span className="group-label">Already in Your Courses?</span>
      <div className="group">
        <label className="row-item">
          <span>It&rsquo;s this one</span>
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Choose</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>
      {picked && <button className="btn-tinted" onClick={() => onUse(picked.id)}>Put {picked.name} Here</button>}
      <p className="footnote">These are your courses that aren&rsquo;t on the map yet. Your rounds there stay with it.</p>
    </>
  )
}
