import { useState } from 'react'
import type { ReactNode } from 'react'
import { progressLabel, toParLabel, totals } from '../domain/scoring'
import type { Hole, HoleScore, Round } from '../domain/types'
import { ChevronRight } from './icons'
import { ScoreEntry } from './ScoreEntry'

const PREF = 'caddy-score-open'
const readPref = () => {
  try {
    return localStorage.getItem(PREF) === '1'
  } catch {
    return false
  }
}
const writePref = (open: boolean) => {
  try {
    localStorage.setItem(PREF, open ? '1' : '0')
  } catch {
    // Private browsing: it just won't be remembered.
  }
}

/**
 * Whether the score steppers are showing. They open by themselves on the
 * green when the hole isn't scored, unless you closed them on this hole.
 */
export function useScoreOpen(round: Round, idx: number, nearGreen: boolean) {
  const [pref, setPref] = useState(readPref)
  const [chosen, setChosen] = useState<{ key: string; open: boolean }>()
  const key = `${round.id}:${idx}`
  const scored = Boolean(round.scores[idx]?.strokes)
  const open = chosen?.key === key ? chosen.open : pref || (nearGreen && !scored)
  const toggle = () => {
    setChosen({ key, open: !open })
    setPref(!open)
    writePref(!open)
  }
  return { open, toggle }
}

/**
 * How you stand today, as a small button beside the shot button: "+3",
 * "thru 6" under it. Tapping it shows the score steppers.
 */
export function ScoreChip({ round, holes, idx, open, onToggle, strokesOnly }: {
  round: Round
  holes: Hole[]
  idx: number
  open: boolean
  onToggle: () => void
  /** The course's pars are stand-ins, so show strokes, not over or under. */
  strokesOnly?: boolean
}) {
  const t = totals(holes, round.scores)
  const today = round.quiet ? undefined : t.holesPlayed ? (strokesOnly ? `${t.strokes}` : toParLabel(t.strokes, t.parPlayed)) : undefined
  const thru = t.holesPlayed ? progressLabel(holes, round.scores, false).replace(/ · .*/, '') : 'Score'
  const here = round.scores[idx]?.strokes
  return (
    <button
      type="button"
      className={open ? 'score-chip on' : 'score-chip'}
      aria-expanded={open}
      aria-label={`${round.quiet ? 'Running score hidden' : today ? `Today ${strokesOnly ? '' : `${today}, `}${t.strokes} strokes ${thru}` : 'No scores yet'}. Hole ${idx + 1}: ${here ?? 'not scored'}. ${open ? 'Hide' : 'Show'} scoring.`}
      onClick={onToggle}
    >
      <b className={today?.startsWith('-') ? 'under' : undefined}>{today ?? (here ?? '–')}</b>
      <span>{thru}</span>
    </button>
  )
}

/** The score steppers for this hole, the rest of the stats, and the full card. */
export function ScorePanel({ hole, idx, score, onChange, onCard, more }: {
  hole: Hole
  idx: number
  score: HoleScore
  onChange: (s: HoleScore) => void
  onCard: () => void
  more?: ReactNode
}) {
  return (
    <div className="score-panel">
      <ScoreEntry key={idx} hole={hole} score={score} onChange={onChange} compact more={more} />
      <button type="button" className="row-link" onClick={onCard}>
        <span>Full Scorecard</span>
        <ChevronRight size={16} />
      </button>
    </div>
  )
}
