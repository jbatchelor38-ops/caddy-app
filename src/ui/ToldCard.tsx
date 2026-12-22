import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { guessKind, KIND_NAMES, MAX_NOTE, TAG_NAMES } from '../domain/caddyLog'
import type { LogEntry } from '../domain/caddyLog'
import { LIE_NAMES, STANCE_NAMES } from '../domain/lie'
import { tidyScore } from '../domain/scoring'
import type { Told } from '../domain/spoken'
import type { BallLie, Course, HoleScore, Round } from '../domain/types'
import { tap } from '../platform/haptics'
import { shotForNote } from '../state/game'
import { newId, withRound } from '../state/helpers'
import { addLogEntry, holeLog, removeLogEntry, whereInRound } from '../state/log'
import type { holeView } from '../state/round'
import { useStore } from '../state/store'
import type { useCaddy } from '../state/useCaddy'
import { displayYards } from './format'
import { ScoreEntry } from './ScoreEntry'

export interface ToldActions {
  /** Saves what's on the card and says what happened. */
  save: () => string
}
type Done = { text: string; undo?: () => void }

/** What was heard, said back before anything is saved. */
export function toldWords(t: Told, hole: number): string {
  if (t.kind === 'club') return `Use your ${t.club.name}?`
  if (t.kind === 'lie') return t.lies.length > 1 ? 'Which one is it? Pick on the screen.' : 'Set that as your lie?'
  if (t.kind === 'note') return 'Save that note?'
  const s = t.score
  const parts = [
    s.strokes !== undefined ? `a ${s.strokes}` : '',
    s.putts !== undefined ? `${s.putts} putt${s.putts === 1 ? '' : 's'}` : '',
    s.fairway ? (s.fairway === 'hit' ? 'fairway hit' : `missed the fairway ${s.fairway}`) : '',
    s.penalties ? `${s.penalties} penalt${s.penalties === 1 ? 'y' : 'ies'}` : '',
  ].filter(Boolean)
  return `Hole ${hole}: ${parts.join(', ')}. Save it?`
}

const same = (a: HoleScore | undefined, b: HoleScore) => {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b)]) as Set<keyof HoleScore>
  return [...keys].every((k) => a?.[k] === b[k])
}

/** The check before saving: change anything here, then keep it or don't. */
export function ToldCard({ told, hole, round, course, view, caddy, actions, onDone }: {
  told: Told
  /** Hole in the round, from 1. */
  hole: number
  round: Round
  course: Course
  view: ReturnType<typeof holeView>
  caddy: ReturnType<typeof useCaddy>
  actions: RefObject<ToldActions | null>
  onDone: (saved?: Done) => void
}) {
  const { data, update } = useStore()
  const holeInfo = view.holes[hole - 1]
  const before = round.scores[hole - 1] ?? {}
  const [draft, setDraft] = useState<HoleScore>(() => {
    if (told.kind !== 'score') return {}
    const merged = { ...before, ...told.score }
    if (merged.strokes !== undefined && merged.putts !== undefined && merged.putts > merged.strokes) merged.putts = merged.strokes
    return tidyScore(merged, holeInfo, merged)
  })
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [])
  const [note, setNote] = useState(told.kind === 'note' ? told.note.slice(0, MAX_NOTE) : '')
  // The shot the note is about, as it stood when you said it.
  const [shot] = useState(() => {
    const s = told.kind === 'note' ? shotForNote(data, round, hole) : undefined
    return s && !data.log.some((e) => e.shotId === s.id) ? s : undefined
  })
  const finish = (d?: Done) => {
    tap()
    onDone(d)
    return d?.text ?? ''
  }

  const saveScore = (): string => {
    if (told.kind !== 'score') return ''
    const put = (sc: HoleScore, only?: HoleScore) => update((d) => {
      const latest = d.rounds.find((r) => r.id === round.id)
      // Taking it back leaves a score you've changed since alone.
      if (!latest || (only && !same(latest.scores[hole - 1], only))) return d
      const scores = latest.scores.slice()
      scores[hole - 1] = sc
      return withRound(d, { ...latest, scores })
    })
    put(draft)
    return finish({ text: `Saved to Hole ${hole}.`, undo: () => put(before, draft) })
  }
  const saveClub = (): string => {
    if (told.kind !== 'club') return ''
    const was = caddy.chosen?.id
    caddy.choose(told.club.id)
    return finish({ text: `Using your ${told.club.name}.`, undo: was ? () => caddy.choose(was) : undefined })
  }
  const saveLie = (lie: BallLie | undefined): string => {
    if (told.kind !== 'lie') return ''
    const { lie: wasLie, stance: wasStance } = caddy.ball
    const stance = told.stance ?? wasStance
    caddy.setLie(lie ?? wasLie, stance)
    const words = [lie ? LIE_NAMES[lie] : '', told.stance ? STANCE_NAMES[told.stance] : ''].filter(Boolean).join(', ')
    return finish({ text: `Lie set: ${words}. Ask me what to hit.`, undo: () => caddy.setLie(wasLie, wasStance) })
  }
  const saveNote = (): string => {
    if (told.kind !== 'note' || (!note.trim() && !told.tags.length)) return ''
    const id = newId('log')
    const kind = shot
      ? data.shots.some((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole && s.at < shot.at) ? 'approach' : 'tee'
      : guessKind(holeLog(data, round.id, hole), holeInfo.par, caddy.onTee)
    const entry: Omit<LogEntry, 'id' | 'at'> = { roundId: round.id, hole, kind, tags: told.tags }
    const club = shot?.clubName ?? caddy.chosen?.name
    if (club) entry.club = club
    if (note.trim()) entry.note = note.trim()
    if (told.yards !== undefined) entry.yards = told.yards
    if (shot) entry.shotId = shot.id
    const where = whereInRound(round, course, hole)
    if (where) Object.assign(entry, where)
    update((d) => addLogEntry(d, entry, Date.now(), id))
    return finish({ text: `Note saved on Hole ${hole} (${KIND_NAMES[kind].toLowerCase()}${club ? `, ${club}` : ''}).`, undo: () => update((d) => removeLogEntry(d, id)) })
  }

  // A spoken "yes" does what the main button does.
  useEffect(() => {
    actions.current = {
      save: () => {
        if (told.kind === 'score') return saveScore()
        if (told.kind === 'club') return saveClub()
        if (told.kind === 'note') return saveNote()
        return told.lies.length > 1 ? 'Which one? Pick it on the screen.' : saveLie(told.lies[0])
      },
    }
    return () => {
      actions.current = null
    }
  })
  const no = <button className="btn-tinted" onClick={() => finish()}>Don&rsquo;t Save</button>

  if (told.kind === 'score') {
    const already = before.strokes !== undefined && before.strokes !== draft.strokes
    const nine = course.nines[round.nineOrder[Math.floor((hole - 1) / 9)]]
    return (
      <section ref={card} className="card told-card" aria-label={`Check the score for hole ${hole}`}>
        <div className="stack">
          <h3 className="card-title">Hole {hole}: Is This Right?</h3>
          <span className="secondary small">{nine?.name} {holeInfo.number} · Par {holeInfo.par}</span>
        </div>
        {[
          ...told.check,
          ...(draft.strokes === undefined ? ['I didn\u2019t hear a score. Tap it in if you have one.'] : []),
          ...(already ? [`This hole already has a ${before.strokes}. Saving replaces it.`] : []),
        ].map((c) => <p key={c} className="told-check">{c}</p>)}
        <ScoreEntry hole={holeInfo} score={draft} onChange={setDraft} />
        <div className="btn-row">
          <button className="btn-filled" disabled={draft.strokes === undefined && draft.putts === undefined} onClick={saveScore}>Save to Hole {hole}</button>
          {no}
        </div>
      </section>
    )
  }
  if (told.kind === 'club') {
    return (
      <section ref={card} className="card told-card" aria-label="Check the club">
        <h3 className="card-title">Use Your {told.club.name}?</h3>
        <p className="body">It carries {displayYards(told.club.carry, data.settings.units)}. The aim and the plan follow the club you pick, for this shot only.</p>
        <div className="btn-row">
          <button className="btn-filled" onClick={saveClub}>Use {told.club.name}</button>
          <button className="btn-tinted" onClick={() => finish()}>Never Mind</button>
        </div>
      </section>
    )
  }
  if (told.kind === 'lie') {
    const stance = told.stance ? STANCE_NAMES[told.stance] : undefined
    return (
      <section ref={card} className="card told-card" aria-label="Check the lie">
        <h3 className="card-title">{told.lies.length > 1 ? 'Which Lie Is It?' : 'Set Your Lie?'}</h3>
        {stance && told.lies.length > 0 && <p className="body">With the slope: {stance}.</p>}
        <div className="told-picks">
          {told.lies.length
            ? told.lies.map((l) => <button key={l} className="btn-filled" onClick={() => saveLie(l)}>{LIE_NAMES[l]}</button>)
            : <button className="btn-filled" onClick={() => saveLie(undefined)}>{stance}</button>}
          <button className="btn-tinted" onClick={() => finish()}>Never Mind</button>
        </div>
      </section>
    )
  }
  return (
    <section ref={card} className="card told-card" aria-label="Check the note">
      <div className="stack">
        <h3 className="card-title">Save This Note?</h3>
        <span className="secondary small">Caddy Log, Hole {hole}{shot ? ` · ${shot.clubName}` : ''}</span>
      </div>
      <textarea className="told-note" aria-label="Note" rows={3} maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)} />
      {told.tags.length > 0 && <p className="secondary small">Heard: {told.tags.map((t) => TAG_NAMES[t]).join(', ')}{told.yards !== undefined ? `, ${displayYards(told.yards, data.settings.units)}` : ''}</p>}
      {told.mishit && shot && <p className="told-check">This also marks your {shot.clubName} shot as a mishit, so it stays out of your distances.</p>}
      <div className="btn-row">
        <button className="btn-filled" disabled={!note.trim() && !told.tags.length} onClick={saveNote}>Save Note</button>
        {no}
      </div>
    </section>
  )
}
