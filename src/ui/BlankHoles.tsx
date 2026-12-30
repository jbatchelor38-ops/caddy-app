import { useState } from 'react'
import { blankHoles, scoreHint } from '../domain/quickScore'
import type { Hole, HoleScore, Round } from '../domain/types'
import { withRound } from '../state/helpers'
import { useStore } from '../state/store'
import { QuickScore } from './QuickScore'

/**
 * Before a round is finished: the holes you played past without a score, one
 * at a time, in a tap or two each. You can finish without them.
 */
export function BlankHoles({ round, holes }: { round: Round; holes: Hole[] }) {
  const { data, update } = useStore()
  // The hole just given a score stays up until its putts are in too.
  const [open, setOpen] = useState<number>()
  const blank = blankHoles(round.scores, holes.length)
  const i = open !== undefined && round.scores[open]?.putts === undefined ? open : blank[0]
  if (i === undefined) return null
  const left = blank.length - (blank.includes(i) ? 1 : 0)
  const save = (sc: HoleScore) => {
    setOpen(sc.putts === undefined ? i : undefined)
    update((d) => {
      const latest = d.rounds.find((r) => r.id === round.id) ?? round
      return withRound(d, { ...latest, scores: holes.map((_h, n) => (n === i ? sc : latest.scores[n] ?? {})) })
    })
  }
  const shots = round.tournament ? [] : data.shots.filter((s) => s.roundId === round.id && s.source === 'app' && s.hole === i + 1)
  const hint = scoreHint(holes[i], round.scores[i] ?? {}, shots)
  return (
    <div className="blank-hole">
      <QuickScore key={i}
        hole={holes[i]} score={round.scores[i] ?? {}} hint={hint} onPick={save} where={`on Hole ${i + 1}, par ${holes[i].par}`}
        aside={!blank.includes(i) && <button type="button" className="text-btn" onClick={() => setOpen(undefined)}>Skip Putts</button>} />
      <p className="footnote flush" role="status">
        {blank.includes(i) ? 'This hole has no score yet.' : 'Score saved.'}{left ? ` ${left} more after it.` : ''}
      </p>
    </div>
  )
}
