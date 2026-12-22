import { useState } from 'react'
import type { ReactNode } from 'react'
import { progressLabel, toParLabel, totals } from '../domain/scoring'
import { tap } from '../platform/haptics'
import type { ScoreHint } from '../domain/quickScore'
import type { Hole, HoleScore, Round } from '../domain/types'
import { ChevronRight, CloseIcon } from './icons'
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
 * `nearGreen` stays false while a shot is still being tracked in.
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
      {/* Nothing to total yet, and the panel above says Score: this just closes it. */}
      {open && !today ? <><CloseIcon size={18} /><span>Close</span></> : <><b className={today?.startsWith('-') ? 'under' : undefined}>{today ?? (here ?? '–')}</b>
      <span>{thru}</span></>}
    </button>
  )
}

/** "2 tracked shots + 2 putts": where a filled-in score comes from. */
function hintWords(h: ScoreHint, score: HoleScore): string | undefined {
  const shots = `${h.shots} tracked shot${h.shots === 1 ? '' : 's'}`
  const fairway = h.fairway && !score.fairway ? (h.fairway === 'hit' ? 'fairway hit' : `tee shot ${h.fairway}`) : ''
  if (score.strokes !== undefined) return undefined
  if (h.strokes === undefined) return `${shots} to the green. Add your putts and your score fills in.`
  const parts = [shots, `${score.putts} putt${score.putts === 1 ? '' : 's'}`, score.penalties ? `${score.penalties} penalt${score.penalties === 1 ? 'y' : 'ies'}` : ''].filter(Boolean)
  return `From ${parts.join(' + ')}${fairway ? `, ${fairway}` : ''}. Saving keeps it, or change it first.`
}

/** The score steppers for this hole, the rest of the stats, and Save & Next Hole. */
export function ScorePanel({ hole, idx, score, onChange, onCard, onNext, more, hint }: {
  hole: Hole
  idx: number
  score: HoleScore
  onChange: (s: HoleScore) => void
  onCard: () => void
  /** Moves to the next hole. Missing on the last one. */
  onNext?: () => void
  hint?: ScoreHint
  more?: ReactNode
}) {
  const words = hint && hintWords(hint, score)
  const strokes = score.strokes ?? hint?.strokes
  const save = () => {
    // The number and the fairway on screen, now that you've said so.
    if (score.strokes === undefined && hint?.strokes !== undefined)
      onChange({ ...score, strokes: hint.strokes, ...(hint.fairway && !score.fairway ? { fairway: hint.fairway } : {}) })
    tap(14)
    if (onNext) onNext()
    else onCard()
  }
  return (
    <div className="score-panel">
      <ScoreEntry key={idx} hole={hole} score={score} onChange={onChange} compact more={more} hint={hint} />
      {words && <p className="score-hint" role="status">{words}</p>}
      <div className="score-done">
        <button type="button" className="text-btn" onClick={onCard}>Full Card</button>
        <button type="button" className="btn-tinted" disabled={strokes === undefined} onClick={save}>
          {onNext ? 'Save & Next Hole' : 'Save & See Card'}
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}
