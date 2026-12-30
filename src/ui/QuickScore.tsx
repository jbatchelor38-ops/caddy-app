import { useRef } from 'react'
import type { ReactNode } from 'react'
import { scoreName } from '../domain/scoring'
import { quickAsk, quickPicks, quickTap } from '../domain/quickScore'
import type { ScoreHint } from '../domain/quickScore'
import type { Hole, HoleScore } from '../domain/types'
import { tap } from '../platform/haptics'

/** The putts take the score's place at once: a double tap mustn't answer both. */
const DOUBLE_TAP_MS = 400

const NAMES = { eagle: 'Eagle', birdie: 'Birdie', par: 'Par', bogey: 'Bogey', double: 'Double', triple: 'Triple' } as const
const nameOf = (strokes: number, par: number) => (strokes === 1 ? 'Ace' : strokes - par > 3 ? `+${strokes - par}` : NAMES[scoreName(strokes, par)])

/**
 * A hole in one or two taps: your score, then your putts. When every shot to
 * the green was tracked, the putts are all it asks. Shows nothing once the
 * hole has both.
 */
export function QuickScore({ hole, score, hint, onPick, where = '', aside, onPenalty }: {
  hole: Hole
  score: HoleScore
  hint?: ScoreHint
  onPick: (s: HoleScore) => void
  /** Which hole, for when it isn't the one on screen: "on Hole 4". */
  where?: string
  /** A small button at the end of the title line. */
  aside?: ReactNode
  /** Adds a penalty stroke (or takes one off) while the tracked shots are being counted. */
  onPenalty?: (by: 1 | -1) => void
}) {
  const tapped = useRef(-DOUBLE_TAP_MS)
  const ask = quickAsk(score, hint)
  if (!ask) return null
  // A drop isn't a tracked shot, so this is the moment to count it.
  const counting = ask === 'putts' && score.strokes === undefined && Boolean(hint)
  const pens = score.penalties ?? 0
  const once = (act: () => void) => {
    const at = performance.now()
    if (at - tapped.current < DOUBLE_TAP_MS) return
    tapped.current = at
    tap()
    act()
  }
  const title = `${ask === 'score' ? 'Your score' : 'Putts'}${where ? ` ${where}` : ''}`
  return (
    <div className="quick" role="group" aria-label={title}>
      <div className="quick-head"><span className="quick-title">{title}{ask === 'putts' && score.strokes === undefined && hint ? <span className="secondary"> · {hint.shots}{pens ? '' : ' tracked'} shot{hint.shots === 1 ? '' : 's'}{pens ? ` + ${pens} penalt${pens === 1 ? 'y' : 'ies'}` : ''}</span> : null}</span>
        {counting && onPenalty ? (
          <span className="quick-pen">
            {/* Always last, so it stays put between two taps. */}
            {pens > 0 ? <button type="button" className="text-btn" aria-label="Take off a penalty" onClick={() => once(() => onPenalty(-1))}>Undo</button> : aside}
            <button type="button" className="text-btn" aria-label="Add a penalty stroke" onClick={() => once(() => onPenalty(1))}>+ Penalty</button>
          </span>
        ) : aside}
      </div>
      <div className="quick-row">
        {quickPicks(hole, score, hint).map((p) => {
          const under = ask === 'score' ? nameOf(p.strokes, hole.par) : score.strokes === undefined ? `for ${p.strokes}` : p.value === 0 ? 'Holed' : p.value === 1 ? 'putt' : 'putts'
          return (
            <button
              key={p.value}
              type="button"
              aria-label={ask === 'score' ? `${p.value}, ${under}` : `${p.value} ${p.value === 1 ? 'putt' : 'putts'}, ${p.strokes} for the hole`}
              onClick={(e) => {
                if (e.timeStamp - tapped.current < DOUBLE_TAP_MS) return
                tapped.current = e.timeStamp
                tap(14)
                onPick(quickTap(hole, score, p, hint))
              }}
            ><b>{p.value}</b><span aria-hidden="true">{under}</span></button>
          )
        })}
      </div>
    </div>
  )
}
