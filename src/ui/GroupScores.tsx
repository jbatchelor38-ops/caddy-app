import { useState } from 'react'
import type { Hole, Round } from '../domain/types'
import { toParLabel } from '../domain/scoring'
import { MAX_GROUP } from '../state/data'
import { addPlayer, playerTotal, recentNames, removePlayer, setPlayerScore } from '../state/log'
import { useStore } from '../state/store'
import { CloseIcon, PeopleIcon } from './icons'
import { Stepper } from './ScoreEntry'

/**
 * Names to add: a box to type one, and the people you've played with lately
 * as one-tap chips.
 */
function AddNames({ names, onAdd }: { names: string[]; onAdd: (name: string) => void }) {
  const { data } = useStore()
  const [text, setText] = useState('')
  const taken = new Set(names.map((n) => n.toLowerCase()))
  const recent = recentNames(data).filter((n) => !taken.has(n.toLowerCase()))
  const full = names.length >= MAX_GROUP
  const add = () => {
    const n = text.trim()
    if (!n || full || taken.has(n.toLowerCase())) return
    onAdd(n)
    setText('')
  }
  if (full) return <p className="footnote">{MAX_GROUP} players is the most.</p>
  return (
    <>
      <form className="ask-box group-add" onSubmit={(e) => { e.preventDefault(); add() }}>
        <label className="ask-field">
          <input
            aria-label="Player's name"
            placeholder="Add a player"
            value={text}
            maxLength={30}
            autoCapitalize="words"
            enterKeyHint="done"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <button className="btn-small" type="submit" disabled={!text.trim()}>Add</button>
      </form>
      {recent.length > 0 && (
        <div className="chips">
          {recent.map((n) => <button key={n} type="button" className="chip" onClick={() => onAdd(n)}>+ {n}</button>)}
        </div>
      )}
    </>
  )
}

/** Who you're playing with, set before the round starts. */
export function GroupSetup({ names, setNames }: { names: string[]; setNames: (n: string[]) => void }) {
  return (
    <>
      <span className="group-label">Playing With</span>
      <div className="group group-setup">
        {names.length > 0 && (
          <div className="chips group-names">
            {names.map((n) => (
              <span key={n} className="hazard-chip">
                {n}
                <button type="button" aria-label={`Remove ${n}`} onClick={() => setNames(names.filter((x) => x !== n))}><CloseIcon size={12} /></button>
              </span>
            ))}
          </div>
        )}
        <AddNames names={names} onAdd={(n) => setNames([...names, n])} />
      </div>
      <p className="footnote">Optional. Keep their scores on the Card tab. Their scores never count in your stats or handicap.</p>
    </>
  )
}

/** Everyone else's score on this hole, with their running total. */
export function GroupScores({ round, idx, hole, holes, compact }: { round: Round; idx: number; hole: Hole; holes: Hole[]; compact?: boolean }) {
  const { update } = useStore()
  const [editing, setEditing] = useState(false)
  const group = round.group ?? []
  if (!group.length && compact) return null
  return (
    <div className={compact ? 'group-scores compact' : 'group-scores'}>
      <div className="group-scores-head">
        <span className="label"><PeopleIcon size={15} /> Your group</span>
        <button type="button" className="text-btn small-btn" onClick={() => setEditing(!editing)} aria-expanded={editing}>
          {editing ? 'Done' : group.length ? 'Edit' : 'Add Players'}
        </button>
      </div>
      {group.map((p) => {
        let par = 0
        p.strokes.forEach((s, i) => { if (s !== null && holes[i]) par += holes[i].par })
        const t = playerTotal(p)
        return (
          <div key={p.id} className="player-row">
            <span className="stack player-name">
              <span>{p.name}</span>
              <span className="secondary small">{t.played ? `${t.strokes} · ${toParLabel(t.strokes, par)} thru ${t.played}` : 'No scores yet'}</span>
            </span>
            {editing ? (
              <button className="btn-small destructive-small" onClick={() => update((d) => removePlayer(d, round.id, p.id))} aria-label={`Remove ${p.name}`}>Remove</button>
            ) : (
              <Stepper
                label={p.name}
                hideLabel
                value={p.strokes[idx] ?? undefined}
                start={hole.par}
                min={1}
                onChange={(v) => update((d) => setPlayerScore(d, round.id, p.id, idx, v))}
              />
            )}
          </div>
        )
      })}
      {editing && <AddNames names={group.map((p) => p.name)} onAdd={(n) => update((d) => addPlayer(d, round.id, n))} />}
      {!group.length && !editing && <p className="footnote flush">Keep score for the people you&rsquo;re playing with.</p>}
    </div>
  )
}
