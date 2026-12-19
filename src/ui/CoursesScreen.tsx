import { useRef, useState } from 'react'
import { applyOsmHoles, fetchOsmHoles } from '../data/osm'
import type { Course, Settings } from '../domain/types'
import { greenMiddle } from '../geo/geo'
import type { AppData } from '../state/store'
import { useStore, withCourse } from '../state/store'

export function CoursesScreen() {
  const { data, update } = useStore()
  const [openId, setOpenId] = useState<string | undefined>()
  const open = data.courses.find((c) => c.id === openId)
  if (open) return <CourseEditor course={open} onClose={() => setOpenId(undefined)} />

  const setSettings = (patch: Partial<Settings>) =>
    update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))

  return (
    <div className="page">
      <h1>Courses</h1>
      <ul className="list">
        {data.courses.map((c) => {
          const all = c.nines.flatMap((n) => n.holes)
          const mapped = all.filter((h) => greenMiddle(h.green)).length
          return (
            <li key={c.id}>
              <button className="list-item" onClick={() => setOpenId(c.id)}>
                <span>
                  {c.name}
                  <small> {c.nines.map((n) => n.name).join(' / ')}</small>
                </span>
                <small>{mapped}/{all.length} greens mapped</small>
              </button>
            </li>
          )
        })}
      </ul>

      <h2>Settings</h2>
      <label className="field">
        Distances in
        <select value={data.settings.units} onChange={(e) => setSettings({ units: e.target.value as Settings['units'] })}>
          <option value="yards">Yards</option>
          <option value="meters">Meters</option>
        </select>
      </label>
      <label className="field">
        Satellite photos
        <select value={data.settings.imagery} onChange={(e) => setSettings({ imagery: e.target.value as Settings['imagery'] })}>
          <option value="esri">Esri (sharper)</option>
          <option value="usgs">USGS (public domain, US only)</option>
        </select>
      </label>
      <label className="field check">
        <input
          type="checkbox"
          checked={data.settings.keepScreenOn}
          onChange={(e) => setSettings({ keepScreenOn: e.target.checked })}
        />
        Keep the screen on during a round
      </label>

      <h2>Backup</h2>
      <p className="hint">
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
  const save = () => {
    const blob = new Blob([JSON.stringify({ app: 'caddy', version: 1, data }, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `caddy-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const load = async (f: File) => {
    try {
      const parsed = JSON.parse(await f.text()) as { app?: string; data?: AppData }
      if (parsed.app !== 'caddy' || !parsed.data?.courses) throw new Error('not a caddy backup')
      update(() => parsed.data as AppData)
      setMsg('Backup restored.')
    } catch (e) {
      setMsg(`Couldn't read that file: ${(e as Error).message}`)
    }
  }
  return (
    <>
      <div className="row">
        <button onClick={save}>Save backup</button>
        <button onClick={() => file.current?.click()}>Restore backup</button>
      </div>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => e.target.files?.[0] && void load(e.target.files[0])}
      />
      {msg && <p className="hint">{msg}</p>}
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
      const { course: next, filled } = applyOsmHoles(course, holes)
      save(next)
      setStatus(`Found ${holes.length} holes. Filled in ${filled} that weren't mapped yet.`)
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
      <button onClick={onClose}>‹ Courses</button>
      <h1>{course.name}</h1>
      {course.note && <p className="hint">{course.note}</p>}
      <button onClick={() => void checkOsm()}>Check OpenStreetMap for hole maps</button>
      {status && <p className="hint">{status}</p>}

      {course.nines.map((nine, n) => (
        <div key={n}>
          <label className="field">
            Nine {n + 1} name
            <input
              value={nine.name}
              onChange={(e) =>
                save({ ...course, nines: course.nines.map((x, i) => (i === n ? { ...x, name: e.target.value } : x)) })
              }
            />
          </label>
          <table className="sc edit">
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
          </table>
        </div>
      ))}
    </div>
  )
}
