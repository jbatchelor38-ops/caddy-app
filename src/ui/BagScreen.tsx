import { useState } from 'react'
import type { Club } from '../domain/types'
import { newId } from '../state/helpers'
import { useStore } from '../state/store'
import { BackupNudge } from './Backup'
import { ChevronRight } from './icons'

const AXIS_MIN = 30
const AXIS_MAX = 280
const pct = (y: number) => `${(Math.min(Math.max(y, AXIS_MIN), AXIS_MAX) - AXIS_MIN) / (AXIS_MAX - AXIS_MIN) * 100}%`

export function BagScreen({ onCourses, onGame }: { onCourses: () => void; onGame: () => void }) {
  const { data, update } = useStore()
  const [editing, setEditing] = useState(false)
  const clubs = data.bag
  const setClubs = (bag: Club[]) => update((d) => ({ ...d, bag }))
  const change = (id: string, patch: Partial<Club>) => setClubs(clubs.map((c) => (c.id === id ? { ...c, ...patch } : c)))

  // While editing, keep rows where they are so nothing jumps as you type.
  const [order, setOrder] = useState(() => sortIds(clubs))
  const sorted = [
    ...order.map((id) => clubs.find((c) => c.id === id)).filter((c): c is Club => Boolean(c)),
    ...clubs.filter((c) => !order.includes(c.id)),
  ]

  return (
    <div className="page">
      <div className="title-row">
        <div className="stack">
          <h1 className="large-title">My Bag</h1>
          <span className="secondary">Carry in the air, on a normal swing</span>
        </div>
        <button
          className="text-btn strong"
          onClick={() => {
            setOrder(sortIds(clubs))
            setEditing(!editing)
          }}
        >{editing ? 'Done' : 'Edit'}</button>
      </div>
      {!editing && <BackupNudge />}

      {editing ? (
        <>
          <div className="group">
            {sorted.map((c) => (
              <div key={c.id} className={c.enabled ? 'row-item club-edit' : 'row-item club-edit off'}>
                <input aria-label="Club name" value={c.name} onChange={(e) => change(c.id, { name: e.target.value })} />
                <input
                  aria-label={`${c.name} carry in yards`}
                  type="number"
                  inputMode="numeric"
                  value={c.carry || ''}
                  onChange={(e) => change(c.id, { carry: Number(e.target.value) || 0 })}
                />
                <span className="secondary">yd</span>
                <label className="switch">
                  <input type="checkbox" checked={c.enabled} onChange={(e) => change(c.id, { enabled: e.target.checked })} />
                  <span className="visually-hidden">{c.name} in bag</span>
                </label>
                <button className="icon-btn destructive" aria-label={`Remove ${c.name}`} onClick={() => setClubs(clubs.filter((x) => x.id !== c.id))}>−</button>
              </div>
            ))}
          </div>
          <button className="btn-tinted" onClick={() => setClubs([...clubs, { id: newId('club'), name: 'New Club', carry: 0, enabled: true }])}>
            Add Club
          </button>
          <p className="footnote">Switch a club off to leave it out of the caddy's picks without deleting it.</p>
        </>
      ) : (
        <div className="group bag-chart">
          <div className="axis" aria-hidden="true">
            <span className="club-name">Club</span>
            <span className="axis-track">
              {[50, 100, 150, 200, 250].map((y) => <span key={y} style={{ left: pct(y) }}>{y}</span>)}
            </span>
            <span className="carry">Yards</span>
          </div>
          {sorted.filter((c) => c.enabled).map((c) => (
            <div key={c.id} className="bag-row">
              <span className="club-name">{c.name}</span>
              <span className="axis-track bar" aria-hidden="true">
                <span className="bar-fill" style={{ width: pct(c.carry) }} />
                <span className="bar-dot" style={{ left: pct(c.carry) }} />
              </span>
              <span className="carry">{c.carry || '–'}</span>
            </div>
          ))}
        </div>
      )}

      <div className="group spaced">
        <button className="row-item link" onClick={onGame}>
          <span className="stack">
            <span>My Game</span>
            <span className="secondary small">Your real distances, misses, and 18Birdies import</span>
          </span>
          <ChevronRight size={16} />
        </button>
        <button className="row-item link" onClick={onCourses}>
          <span>Courses &amp; Settings</span>
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

function sortIds(clubs: Club[]): string[] {
  return clubs.slice().sort((a, b) => b.carry - a.carry).map((c) => c.id)
}
