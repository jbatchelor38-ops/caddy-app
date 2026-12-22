import { useMemo, useState } from 'react'
import { goalAdvice, goalKey, goalLine, goalName, goalProgress } from '../domain/goal'
import type { Course, Hole, Round, RoundGoal } from '../domain/types'
import { goalsFor } from '../state/goals'
import { withRound } from '../state/helpers'
import { useStore } from '../state/store'

const CUSTOM = 'custom'

/** Picks a scoring goal, or none. */
export function GoalPicker({ course, nineOrder, tee, goal, onChange }: {
  course: Course
  nineOrder: number[]
  tee: string
  goal: RoundGoal | undefined
  onChange: (g: RoundGoal | undefined) => void
}) {
  const { data } = useStore()
  const order = nineOrder.join(',')
  const choices = useMemo(() => goalsFor(data, course, { nineOrder: order.split(',').map(Number), tee }), [data, course, order, tee])
  const holes = nineOrder.length * 9
  const [text, setText] = useState(goal?.kind === 'custom' ? `${goal.target}` : '')
  const custom = goal?.kind === 'custom'
  // A goal kept from another day may not be one of today's choices.
  const extra = goal && !custom && !choices.some((c) => c.key === goalKey(goal)) ? [{ key: goalKey(goal), goal }] : []
  const all = [...extra, ...choices]
  const least = holes, most = holes * 12
  const valid = (n: number) => Number.isInteger(n) && n >= least && n <= most
  return (
    <>
      <label className="row-item">
        <span>Goal</span>
        <select
          value={custom ? CUSTOM : goalKey(goal)}
          onChange={(e) => {
            const v = e.target.value
            if (v === CUSTOM) {
              const start = holes > 9 ? 95 : 48
              setText(`${start}`)
              return onChange({ kind: 'custom', target: start })
            }
            onChange(all.find((c) => c.key === v)?.goal)
          }}
        >
          <option value="">No Goal</option>
          {all.map((c) => <option key={c.key} value={c.key}>{goalName(c.goal)}</option>)}
          <option value={CUSTOM}>My Own Target</option>
        </select>
      </label>
      {custom && (
        <label className="row-item">
          <span>Target score</span>
          <input
            inputMode="numeric"
            enterKeyHint="done"
            value={text}
            maxLength={3}
            onChange={(e) => {
              const t = e.target.value.replace(/\D/g, '')
              setText(t)
              if (valid(Number(t))) onChange({ kind: 'custom', target: Number(t) })
            }}
            onBlur={() => goal && setText(`${goal.target}`)}
          />
        </label>
      )}
    </>
  )
}

/** The goal in play on the Caddy tab: where you stand, and what it means for the next shot. */
export function GoalCard({ round, holes }: { round: Round; holes: Hole[] }) {
  const { update } = useStore()
  const p = round.goal && goalProgress(round.goal, holes, round.scores)
  if (!round.goal || !p) return null
  const quiet = (on: boolean) => update((d) => ({ ...d, rounds: d.rounds.map((r) => (r.id === round.id ? { ...r, quiet: on || undefined } : r)) }))
  // How to play the rest of the round is advice; where you stand isn't.
  const tip = round.tournament ? undefined : goalAdvice(p)
  return (
    <div className="card goal-card">
      <div className="goal-head">
        <span className="card-title">{goalName(round.goal)}</span>
        <button type="button" className="text-btn" onClick={() => quiet(!round.quiet)}>{round.quiet ? 'Show Score' : 'Hide Score'}</button>
      </div>
      {round.quiet
        ? <p className="secondary">Your running score is hidden. One shot at a time.</p>
        : <p className="body">{goalLine(p)}{tip ? ` ${tip}` : ''}</p>}
    </div>
  )
}

/** On the Card tab during a round: change the goal, or hide the running score. */
export function GoalRows({ round, course }: { round: Round; course: Course }) {
  const { update } = useStore()
  const set = (change: Partial<Round>) => update((d) => {
    const r = d.rounds.find((x) => x.id === round.id)
    return r ? withRound(d, { ...r, ...change }) : d
  })
  return (
    <div className="group">
      <GoalPicker course={course} nineOrder={round.nineOrder} tee={round.tee} goal={round.goal} onChange={(goal) => set({ goal })} />
      <label className="row-item">
        <span>Hide running score</span>
        <span className="switch"><input type="checkbox" checked={Boolean(round.quiet)} onChange={(e) => set({ quiet: e.target.checked || undefined })} /></span>
      </label>
    </div>
  )
}
