import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { guessKind, LOG_KINDS, MAX_NOTE, MAX_PLAN, shotName, TAG_GROUPS, TAG_NAMES, whatHappened } from '../domain/caddyLog'
import type { LogEntry, LogKind, LogTag } from '../domain/caddyLog'
import type { Course, Round, Shot } from '../domain/types'
import { yardsBetween } from '../geo/geo'
import { tap } from '../platform/haptics'
import { addLogEntry, holeLog, removeLogEntry, whereInRound } from '../state/log'
import { lastTimeHere } from '../domain/caddyLog'
import { useStore } from '../state/store'
import { unitShort } from './format'
import { CloseIcon, PlayIcon, StopIcon } from './icons'
import { loadRecording, removeRecording } from '../platform/voiceNotes'

export interface LogDefaults {
  /** The club the caddy picked, or yours. */
  club?: string
  /** What the caddy planned, in a few words. */
  plan?: string
  onTee?: boolean
  /** Your last GPS shot on this hole, measured or not. */
  shot?: Shot
}

/**
 * Write down what a shot really did: a few taps, an optional distance and a
 * note. Opens over the map, so you don't lose your place.
 */
export function CaddyLogSheet({ round, course, hole, par, defaults = {}, onClose }: {
  round: Round
  course: Course | undefined
  /** Hole in the round, from 1. */
  hole: number
  par: number
  defaults?: LogDefaults
  onClose: () => void
}) {
  const { data, update } = useStore()
  const units = data.settings.units
  const u = unitShort(units)
  const toUnits = (y: number) => (units === 'yards' ? Math.round(y) : Math.round(y * 0.9144))
  const fromUnits = (n: number) => (units === 'yards' ? n : Math.round(n / 0.9144))
  const fmt = (y: number) => `${toUnits(y)} ${u}`
  const onHole = holeLog(data, round.id, hole)
  // A GPS shot from this hole: its club and how far it went fill themselves in.
  const shot = defaults.shot && defaults.shot.roundId === round.id && defaults.shot.hole === hole ? defaults.shot : undefined
  const measured = shot?.to ? yardsBetween(shot.from, shot.to) : undefined
  const already = shot ? data.log.some((e) => e.shotId === shot.id) : false
  const linked = shot && !already ? shot : undefined

  const [kind, setKind] = useState<LogKind>(() => guessKind(onHole, par, Boolean(defaults.onTee)))
  const clubs = data.bag.filter((c) => c.enabled).map((c) => c.name)
  const [club, setClub] = useState<string | undefined>(linked?.clubName ?? defaults.club)
  const [plan, setPlan] = useState(defaults.plan ?? '')
  const [tags, setTags] = useState<LogTag[]>([])
  const [yards, setYards] = useState(linked && measured !== undefined ? String(toUnits(measured)) : '')
  const [note, setNote] = useState('')
  const [saved, setSaved] = useState<string>()
  const where = whereInRound(round, course, hole)
  const last = where ? lastTimeHere(data.log, where, round.id) : []
  const sheet = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  // Focus moves into the sheet when it opens and back when it closes; Escape closes it.
  // Only once: GPS updates re-render the map behind it every second.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    sheet.current?.focus()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      prev?.focus?.()
    }
  }, [])

  const toggle = (t: LogTag) => {
    tap()
    setTags((x) => {
      if (x.includes(t)) return x.filter((y) => y !== t)
      // Left and right, short and long, good and a mishit: one or the other.
      const opposite: Partial<Record<LogTag, LogTag[]>> = {
        left: ['right'], right: ['left'], short: ['long'], long: ['short'],
        good: ['topped', 'fat', 'thin', 'shank', 'skied'],
        topped: ['good'], fat: ['good'], thin: ['good'], shank: ['good'], skied: ['good'],
      }
      return [...x.filter((y) => !opposite[t]?.includes(y)), t]
    })
  }
  const yardsNum = yards.trim() ? Number(yards) : undefined
  const yardsOk = yardsNum === undefined || (Number.isFinite(yardsNum) && yardsNum >= 0 && yardsNum <= 500)
  const canSave = yardsOk && (tags.length > 0 || note.trim().length > 0 || yardsNum !== undefined)

  const save = () => {
    if (!canSave) return
    const entry: Omit<LogEntry, 'id' | 'at'> = { roundId: round.id, hole, kind, tags }
    if (club) entry.club = club
    if (plan.trim()) entry.plan = plan.trim().slice(0, MAX_PLAN)
    if (yardsNum !== undefined) entry.yards = fromUnits(Math.round(yardsNum))
    if (note.trim()) entry.note = note.trim().slice(0, MAX_NOTE)
    if (linked) entry.shotId = linked.id
    if (where) Object.assign(entry, where)
    update((d) => addLogEntry(d, entry))
    tap()
    setSaved(`${shotName({ ...entry, id: '', at: 0 } as LogEntry)} saved.`)
    // Ready for the next shot on this hole.
    setTags([])
    setNote('')
    setYards('')
    setPlan('')
    setKind(kind === 'tee' ? (par === 3 ? 'short' : 'approach') : kind === 'short' ? 'putt' : kind)
  }

  return createPortal(
    <div className="log-backdrop" onClick={onClose}>
      <div
        ref={sheet}
        className="log-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Caddy Log, hole ${hole}`}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="grabber" aria-hidden="true" />
        <div className="log-head">
          <div className="stack">
            <h2 className="card-title">Caddy Log</h2>
            <span className="secondary small">Hole {hole} · Par {par}{onHole.length ? ` · ${onHole.length} note${onHole.length === 1 ? '' : 's'}` : ''}</span>
          </div>
          <button className="icon-btn close-btn" onClick={onClose} aria-label="Close"><CloseIcon size={16} /></button>
        </div>

        {last.length > 0 && (
          <p className="log-last"><b>Last time here:</b> {last.map((e) => `${shotName(e)}: ${whatHappened(e, fmt) || e.note || ''}`).join('; ')}</p>
        )}

        <div className="segmented" role="group" aria-label="Which shot">
          {LOG_KINDS.map(([k, name]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{name}</button>
          ))}
        </div>

        <label className="log-field">
          <span className="label">The plan</span>
          <input
            value={plan}
            maxLength={MAX_PLAN}
            placeholder="e.g. Driver, left side of the fairway"
            onChange={(e) => setPlan(e.target.value)}
          />
        </label>

        <div className="log-field">
          <span className="label">Club</span>
          <div className="chips scroller log-clubs" role="group" aria-label="Club">
            {[...clubs, 'Putter'].map((c) => (
              <button key={c} type="button" className="tag" aria-pressed={club === c} onClick={() => setClub(club === c ? undefined : c)}>{c}</button>
            ))}
          </div>
        </div>

        <div className="log-field">
          <span className="label">What really happened</span>
          {TAG_GROUPS.map((g) => (
            <div key={g.label} className="tag-row" role="group" aria-label={g.label}>
              {g.tags.map((t) => (
                <button key={t} type="button" className={`tag tag-${t}`} aria-pressed={tags.includes(t)} onClick={() => toggle(t)}>{TAG_NAMES[t]}</button>
              ))}
            </div>
          ))}
        </div>

        <div className="log-row">
          <label className="log-field yards">
            <span className="label">It went ({u})</span>
            <input
              inputMode="numeric"
              pattern="[0-9]*"
              value={yards}
              placeholder="–"
              aria-invalid={!yardsOk}
              onChange={(e) => setYards(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
            />
          </label>
          <label className="log-field grow">
            <span className="label">Note</span>
            <input
              value={note}
              maxLength={MAX_NOTE}
              enterKeyHint="done"
              placeholder="e.g. topped it, ball above my feet"
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur())}
            />
          </label>
        </div>
        {linked && measured !== undefined && (
          <p className="footnote">Your logged {linked.clubName} went {fmt(measured)} by GPS.{' '}
            A bad strike (topped, fat, thin, shank, skied) keeps it out of the {linked.clubName}&rsquo;s distance.</p>
        )}

        <div className="btn-row">
          <button className="btn-filled" disabled={!canSave} onClick={save}>Save Note</button>
          <button className="btn-tinted" onClick={onClose}>Done</button>
        </div>
        <div role="status" aria-live="polite" className="log-saved">{saved}</div>

        {onHole.length > 0 && (
          <>
            <span className="group-label">This hole</span>
            <div className="group">
              {onHole.map((e) => <LogRow key={e.id} entry={e} fmt={fmt} onDelete={() => { if (e.voice) void removeRecording(e.id); update((d) => removeLogEntry(d, e.id)) }} />)}
            </div>
          </>
        )}
        <p className="footnote">Kept on this phone. The caddy reads your notes to spot habits with each club and to remind you what happened last time on a hole.</p>
      </div>
    </div>,
    document.body,
  )
}

/** One note: the shot, the plan, what happened. */
export function LogRow({ entry: e, fmt, onDelete }: { entry: LogEntry; fmt: (y: number) => string; onDelete?: () => void }) {
  const what = whatHappened(e, fmt)
  return (
    <div className="row-item log-row-item">
      {e.voice && <PlayNote id={e.id} name={shotName(e)} />}
      <span className="stack">
        <span>{shotName(e)}{what ? <>: <b>{what}</b></> : null}</span>
        {e.plan && <span className="secondary small">Plan: {e.plan}</span>}
        {e.note && <span className="small log-note">&ldquo;{e.note}&rdquo;</span>}
      </span>
      {onDelete && (
        <button className="icon-btn subtle" aria-label={`Delete note: ${shotName(e)}`} onClick={onDelete}><CloseIcon size={12} /></button>
      )}
    </div>
  )
}

// One note plays at a time.
let playing: HTMLAudioElement | undefined

/** Plays a spoken note back from the phone. */
function PlayNote({ id, name }: { id: string; name: string }) {
  const [on, setOn] = useState(false)
  const [gone, setGone] = useState(false)
  const play = async () => {
    if (on) {
      playing?.pause()
      setOn(false)
      return
    }
    const blob = await loadRecording(id).catch(() => undefined)
    if (!blob) return setGone(true)
    playing?.pause()
    const url = URL.createObjectURL(blob)
    const a = new Audio(url)
    playing = a
    const stop = () => {
      setOn(false)
      URL.revokeObjectURL(url)
    }
    a.onended = stop
    a.onpause = stop
    setOn(true)
    a.play().catch(stop)
  }
  if (gone) return null
  return (
    <button className="play-note" onClick={() => void play()} aria-label={on ? `Stop voice note: ${name}` : `Play voice note: ${name}`}>
      {on ? <StopIcon size={14} /> : <PlayIcon size={14} />}
    </button>
  )
}
