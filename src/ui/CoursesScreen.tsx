import { useRef, useState } from 'react'
import { applyOsmHoles, fetchOsmHoles } from '../data/osm'
import type { Course, Settings } from '../domain/types'
import { greenMiddle } from '../geo/geo'
import type { AppData } from '../state/data'
import { sanitize } from '../state/data'
import { useStore } from '../state/store'
import { withCourse } from '../state/helpers'
import { ChevronLeft, ChevronRight } from './icons'

export function CoursesScreen({ onBack }: { onBack: () => void }) {
  const { data, update } = useStore()
  const [openId, setOpenId] = useState<string | undefined>()
  const open = data.courses.find((c) => c.id === openId)
  if (open) return <CourseEditor course={open} onClose={() => setOpenId(undefined)} />

  const setSettings = (patch: Partial<Settings>) =>
    update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))

  return (
    <div className="page">
      <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Back</button></div>
      <h1 className="large-title">Courses</h1>
      <div className="group">
        {data.courses.map((c) => {
          const all = c.nines.flatMap((n) => n.holes)
          const mapped = all.filter((h) => greenMiddle(h.green)).length
          return (
            <button key={c.id} className="row-item link" onClick={() => setOpenId(c.id)}>
              <span className="stack">
                <span>{c.name}</span>
                <span className="secondary small">{c.nines.map((n) => n.name).join(' / ')} · {mapped}/{all.length} greens mapped</span>
              </span>
              <ChevronRight size={16} />
            </button>
          )
        })}
      </div>

      <span className="group-label">Settings</span>
      <div className="group">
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

      <span className="group-label">Backup</span>
      <p className="footnote">
        Everything is saved on this phone only. Save a backup file now and then, so a
        cleared browser or a new phone doesn't lose your rounds and maps.
      </p>
      <Backup />
    </div>
  )
}

function Backup() {
  const { data, update } = useStore()
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const [pending, setPending] = useState<{ data: AppData; summary: string } | undefined>()
  const save = () => {
    const blob = new Blob([JSON.stringify({ app: 'caddy', version: 1, data }, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `caddy-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const load = async (f: File) => {
    setMsg('')
    try {
      const parsed = JSON.parse(await f.text()) as { app?: string; data?: unknown }
      if (parsed.app !== 'caddy' || typeof parsed.data !== 'object') throw new Error('not a caddy backup')
      const { data: clean, dropped } = sanitize(parsed.data)
      const finished = clean.rounds.filter((r) => r.finishedAt).length
      setPending({
        data: clean,
        summary:
          `This backup has ${clean.courses.length} course(s), ${finished} finished round(s) and ${clean.bag.length} clubs.` +
          (dropped.length ? ` Skipping damaged parts: ${dropped.join(', ')}.` : ''),
      })
    } catch (e) {
      setMsg(`Couldn't read that file: ${(e as Error).message}`)
    }
  }
  return (
    <>
      <div className="group">
        <button className="row-item link" onClick={save}><span>Save Backup</span></button>
        <button className="row-item link" onClick={() => file.current?.click()}><span>Restore Backup…</span></button>
      </div>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          // Reset so picking the same file again still fires a change.
          e.target.value = ''
          if (f) void load(f)
        }}
      />
      {pending && (
        <div className="group confirm">
          <p>{pending.summary} Restoring replaces everything on this phone now.</p>
          <div className="btn-row">
            <button
              className="btn-destructive"
              onClick={() => {
                update(() => pending.data)
                setPending(undefined)
                setMsg('Backup restored.')
              }}
            >Replace my data</button>
            <button className="btn-tinted" onClick={() => setPending(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p className="footnote">{msg}</p>}
    </>
  )
}

function CourseEditor({ course, onClose }: { course: Course; onClose: () => void }) {
  const { update } = useStore()
  const [status, setStatus] = useState('')
  const save = (c: Course) => update((d) => withCourse(d, { ...c, updatedAt: Date.now() }))

  const checkOsm = async () => {
    setStatus('Checking OpenStreetMap…')
    try {
      const holes = await fetchOsmHoles(course)
      if (holes.length === 0) {
        setStatus('OpenStreetMap has no holes or greens for this course yet. Map them on the Play tab.')
        return
      }
      // Apply to the latest copy, so edits made while this ran are kept.
      let filled = 0
      update((d) => {
        const latest = d.courses.find((c) => c.id === course.id) ?? course
        const result = applyOsmHoles(latest, holes)
        filled = result.filled
        return withCourse(d, result.course)
      })
      setStatus(`Found ${holes.length} holes. Filled in ${filled} that weren't mapped yet. Map data © OpenStreetMap contributors.`)
    } catch (e) {
      setStatus((e as Error).message)
    }
  }

  const setHoleField = (n: number, h: number, field: 'par' | 'handicap', v: number) =>
    save({
      ...course,
      nines: course.nines.map((nine, i) =>
        i !== n ? nine : { ...nine, holes: nine.holes.map((x) => (x.number === h ? { ...x, [field]: v } : x)) },
      ),
    })

  return (
    <div className="page">
      <div className="nav-row"><button className="text-btn" onClick={onClose}><ChevronLeft size={22} /> Courses</button></div>
      <h1 className="large-title">{course.name}</h1>
      {course.note && <p className="footnote">{course.note}</p>}
      <button className="btn-tinted" onClick={() => void checkOsm()}>Check OpenStreetMap for Hole Maps</button>
      <p className="footnote">Only fills holes you haven't mapped. Map data © OpenStreetMap contributors (ODbL).</p>
      {status && <p className="footnote">{status}</p>}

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
                      <input
                        aria-label={`${nine.name} hole ${h.number} ${field}`}
                        type="number"
                        inputMode="numeric"
                        value={h[field] ?? ''}
                        onChange={(e) => setHoleField(n, h.number, field, Number(e.target.value))}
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
        </div>
      ))}
    </div>
  )
}
