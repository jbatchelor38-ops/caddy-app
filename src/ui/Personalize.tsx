import type { CSSProperties } from 'react'
import { MAX_CADDY_NAME, PERSONAS, cleanCaddyName } from '../domain/persona'
import { SCHEMES, schemeFor } from '../domain/scheme'
import type { BigYards, Persona, Settings } from '../domain/types'
import { useStore } from '../state/store'
import { CheckIcon } from './icons'

/*
 * The rows for making the app your own. Courses & Settings and the welcome
 * show the same ones, so a choice made in one is the choice in the other.
 */

export function useSetSettings() {
  const { update } = useStore()
  return (patch: Partial<Settings>) => update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))
}

/** Name, personality and how much it says. */
export function CaddyRows() {
  const { settings } = useStore().data
  const set = useSetSettings()
  return (
    <>
      <label className="row-item">
        <span>Name</span>
        <input
          key={settings.caddyName ?? ''}
          className="name-field"
          defaultValue={settings.caddyName ?? ''}
          placeholder="Caddy"
          maxLength={MAX_CADDY_NAME}
          autoCapitalize="words"
          autoComplete="off"
          enterKeyHint="done"
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          onBlur={(e) => {
            const caddyName = cleanCaddyName(e.target.value)
            e.target.value = caddyName ?? ''
            if (caddyName !== settings.caddyName) set({ caddyName })
          }}
        />
      </label>
      <label className="row-item">
        <span>Personality</span>
        <select value={settings.persona ?? ''} onChange={(e) => set({ persona: (e.target.value || undefined) as Persona | undefined })}>
          <option value="">Plain</option>
          {PERSONAS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select>
      </label>
      <div className="row-item">
        <span>Says</span>
        <div className="segmented compact" role="group" aria-label="How much your caddy says">
          <button type="button" aria-pressed={Boolean(settings.brief)} onClick={() => set({ brief: true })}>Just the Club</button>
          <button type="button" aria-pressed={!settings.brief} onClick={() => set({ brief: undefined })}>And Why</button>
        </div>
      </div>
    </>
  )
}

export function AppearanceRow() {
  const { settings } = useStore().data
  const set = useSetSettings()
  return (
    <div className="row-item">
      <span>Appearance</span>
      <div className="segmented compact" role="group" aria-label="Appearance">
        {([
          ['light', 'Light'],
          ['dark', 'Dark'],
          ['auto', 'Auto'],
        ] as const).map(([v, label]) => (
          <button key={v} type="button" aria-pressed={settings.appearance === v} onClick={() => set({ appearance: v })}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function SchemePick() {
  const { settings } = useStore().data
  const set = useSetSettings()
  return (
    <div className="scheme-pick" role="group" aria-labelledby="scheme-label">
      <span id="scheme-label">Colors</span>
      <div className="scheme-list">
        {SCHEMES.map((s) => {
          const on = schemeFor(settings.scheme).id === s.id
          return (
            <button key={s.id} type="button" className="scheme" aria-pressed={on} onClick={() => set({ scheme: s.id === 'green' ? undefined : s.id })}>
              <span className="scheme-dot" style={{ '--main': s.main, '--accent': s.accent } as CSSProperties} aria-hidden="true">{on && <CheckIcon />}</span>
              {s.name}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function UnitsRow() {
  const { settings } = useStore().data
  const set = useSetSettings()
  return (
    <label className="row-item">
      <span>Distances in</span>
      <select value={settings.units} onChange={(e) => set({ units: e.target.value as Settings['units'] })}>
        <option value="yards">Yards</option>
        <option value="meters">Meters</option>
      </select>
    </label>
  )
}

export function BigNumberRow() {
  const { settings } = useStore().data
  const set = useSetSettings()
  return (
    <label className="row-item">
      <span className="stack">
        <span>Biggest number on the Hole tab</span>
        <span className="secondary small">Club picks still go to the middle</span>
      </span>
      <select value={settings.bigYards ?? 'middle'} onChange={(e) => set({ bigYards: e.target.value === 'middle' ? undefined : (e.target.value as BigYards) })}>
        <option value="front">Front</option>
        <option value="middle">Middle</option>
        <option value="back">Back</option>
      </select>
    </label>
  )
}

export function CoachTipsRow({ label = 'Tips during a round' }: { label?: string }) {
  const { settings } = useStore().data
  const set = useSetSettings()
  return (
    <label className="row-item">
      <span>{label}</span>
      <select value={settings.coachTips ?? 'all'} onChange={(e) => set({ coachTips: e.target.value === 'all' ? undefined : (e.target.value as 'few' | 'off') })}>
        <option value="all">All</option>
        <option value="few">Only After Trouble</option>
        <option value="off">Off</option>
      </select>
    </label>
  )
}
