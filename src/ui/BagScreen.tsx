import type { Club } from '../domain/types'
import { newId, useStore } from '../state/store'

export function BagScreen() {
  const { data, update } = useStore()
  const clubs = data.bag
  const setClubs = (bag: Club[]) => update((d) => ({ ...d, bag }))
  const change = (id: string, patch: Partial<Club>) =>
    setClubs(clubs.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  const sorted = clubs.slice().sort((a, b) => b.carry - a.carry)

  return (
    <div className="page">
      <h1>My bag</h1>
      <p className="hint">
        Enter how far each club carries in the air, in yards, on a normal swing. The caddy uses
        these to suggest a club. Later phases will learn them from your shots.
      </p>
      <ul className="list bag">
        {sorted.map((c) => (
          <li key={c.id} className={c.enabled ? '' : 'off'}>
            <input
              aria-label="Club name"
              value={c.name}
              onChange={(e) => change(c.id, { name: e.target.value })}
            />
            <input
              aria-label={`${c.name} carry in yards`}
              type="number"
              inputMode="numeric"
              value={c.carry || ''}
              onChange={(e) => change(c.id, { carry: Number(e.target.value) || 0 })}
            />
            <span className="unit">yd</span>
            <label className="toggle">
              <input
                type="checkbox"
                checked={c.enabled}
                onChange={(e) => change(c.id, { enabled: e.target.checked })}
              />
              In bag
            </label>
            <button aria-label={`Remove ${c.name}`} onClick={() => setClubs(clubs.filter((x) => x.id !== c.id))}>✕</button>
          </li>
        ))}
      </ul>
      <button onClick={() => setClubs([...clubs, { id: newId('club'), name: 'New club', carry: 0, enabled: true }])}>
        Add club
      </button>
    </div>
  )
}
