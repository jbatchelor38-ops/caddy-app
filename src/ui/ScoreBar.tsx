import { useState } from 'react'
import type { ReactNode } from 'react'
import { progressLabel, toParLabel, totals } from '../domain/scoring'
import type { Hole, HoleScore, Round } from '../domain/types'
import { ChevronDown, ChevronRight, ChevronUp } from './icons'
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
 * Scoring on the map, folded to one slim row: how you stand today
 * ("+3 thru 6") and this hole's score. Tap it for the steppers and the
 * full scorecard. It opens by itself on the green, when there's a score to
 * enter, unless you fold it.
 */
export function ScoreBar({ round, holes, idx, hole, onChange, nearGreen, onCard, more }: {
  round: Round
  holes: Hole[]
  idx: number
  hole: Hole
  onChange: (s: HoleScore) => void
  nearGreen: boolean
  onCard: () => void
  more?: ReactNode
}) {
  const [pref, setPref] = useState(readPref)
  // What you chose on this hole wins over opening by itself.
  const [chosen, setChosen] = useState<{ key: string; open: boolean }>()
  const key = `${round.id}:${idx}`
  const score = round.scores[idx] ?? {}
  const open = chosen?.key === key ? chosen.open : pref || (nearGreen && !score.strokes)
  const toggle = () => {
    setChosen({ key, open: !open })
    setPref(!open)
    writePref(!open)
  }

  const t = totals(holes, round.scores)
  const today = t.holesPlayed ? toParLabel(t.strokes, t.parPlayed) : undefined
  const thru = t.holesPlayed ? progressLabel(holes, round.scores, false) : 'No scores yet'
  const thisHole = score.strokes
    ? `${score.strokes}${score.putts !== undefined ? ` · ${score.putts} putt${score.putts === 1 ? '' : 's'}` : ''}`
    : 'Not scored'

  return (
    <div className={open ? 'score-bar open' : 'score-bar'}>
      <button type="button" className="score-sum" aria-expanded={open} onClick={toggle}>
        <span className="today">
          <b className={today && today.startsWith('-') ? 'under' : undefined}>{today ?? '–'}</b>
          <span className="secondary small">{today ? `${t.strokes} ${thru}` : thru}</span>
        </span>
        <span className="this-hole">
          <span className="secondary small">Hole {idx + 1}</span>
          <span className={score.strokes ? 'small strong' : 'small secondary'}>{thisHole}</span>
        </span>
        <span className="score-chev" aria-hidden="true">{open ? <ChevronDown size={18} /> : <ChevronUp size={18} />}</span>
        <span className="visually-hidden">{open ? '. Hide scoring.' : '. Show scoring.'}</span>
      </button>
      {open && (
        <>
          <ScoreEntry key={idx} hole={hole} score={score} onChange={onChange} compact more={more} />
          <button type="button" className="row-link" onClick={onCard}>
            <span>Full Scorecard</span>
            <ChevronRight size={16} />
          </button>
        </>
      )}
    </div>
  )
}
