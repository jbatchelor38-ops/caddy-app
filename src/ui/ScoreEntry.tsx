import { useState } from 'react'
import type { ReactNode } from 'react'
import { tap } from '../platform/haptics'
import { missedGreen } from '../domain/scoring'
import { ChevronDown, ChevronUp } from './icons'
import { FIRST_PUTT_BUCKETS } from '../domain/strokesGained'
import type { ScoreHint } from '../domain/quickScore'
import type { FairwayResult, GreenResult, Hole, HoleScore } from '../domain/types'

/**
 * Score entry for one hole. `compact` (on the Play map) shows just score and
 * putts in one slim row with `extra` beside them, and the rest one tap away,
 * so the map stays in view.
 */
export function ScoreEntry({ hole, score, onChange, compact, extra, more: moreContent, hint }: {
  hole: Hole
  score: HoleScore
  onChange: (s: HoleScore) => void
  compact?: boolean
  extra?: ReactNode
  /** Shown with the rest of the stats (on the map, once More Stats is open). */
  more?: ReactNode
  /** What your tracked shots say, shown differently until you confirm it. */
  hint?: ScoreHint
}) {
  const fw: [FairwayResult, string][] = [['left', 'Left'], ['hit', 'Fairway'], ['right', 'Right']]
  const gr: [GreenResult, string, string][] = [['short', 'Short', 'Short of the green'], ['hit', 'GIR', 'Green in regulation'], ['long', 'Long', 'Long of the green']]
  const [more, setMore] = useState(false)
  const short = compact && !more
  const strokes = (
    <Stepper
      label="Score"
      value={score.strokes}
      hint={hint?.strokes}
      start={hole.par}
      min={1}
      stacked={compact}
      onChange={(v) => onChange(tidy({ ...score, strokes: v, putts: v !== undefined && score.putts !== undefined ? Math.min(score.putts, v) : score.putts }, hole, score))}
    />
  )
  const putts = <Stepper label="Putts" value={score.putts} start={2} min={0} max={score.strokes} stacked={compact} onChange={(v) => onChange(tidy({ ...score, putts: v }, hole, score))} />
  return (
    <div className={compact ? 'score compact' : 'score'}>
      {compact ? (
        // On the map: score, putts and the other buttons share one slim row.
        <div className="score-row slim">
          {strokes}
          {putts}
          <span className="score-actions">
            {extra}
            <button type="button" className="icon-action more-score" aria-expanded={more} onClick={() => setMore(!more)}>
              <span className="icon-circle">{more ? <ChevronDown size={20} /> : <ChevronUp size={20} />}</span>
              <span className="label">{more ? 'Less' : 'Stats'}</span>
            </button>
          </span>
        </div>
      ) : (
        <div className="score-row">
          {strokes}
          {putts}
        </div>
      )}
      {!short && hole.par > 3 && (
        <div className="field-block">
          <span className="label">Tee shot</span>
          <div className="segmented" role="group" aria-label="Tee shot">
            {fw.map(([f, name]) => (
              <button
                key={f}
                type="button"
                aria-pressed={score.fairway === f}
                className={!score.fairway && hint?.fairway === f ? 'hinted' : undefined}
                onClick={() => onChange({ ...score, fairway: score.fairway === f ? undefined : f })}
              >{name}</button>
            ))}
          </div>
        </div>
      )}
      {!short && (
        <div className="field-block">
          <span className="label">Green in regulation</span>
          <div className="segmented" role="group" aria-label="Green in regulation">
            {gr.map(([g, name, spoken]) => (
              <button
                key={g}
                type="button"
                aria-pressed={score.green === g}
                aria-label={spoken}
                onClick={() => onChange(tidy({ ...score, green: score.green === g ? undefined : g }, hole, score))}
              >{name}</button>
            ))}
          </div>
        </div>
      )}
      {!short && <div className="score-row single">
        <Stepper label="Penalties" value={score.penalties} start={0} min={0} onChange={(v) => onChange({ ...score, penalties: v || undefined })} />
      </div>}
      {!short && score.putts !== undefined && score.putts > 0 && (
        <div className="field-block">
          <span className="label">First putt (feet)</span>
          <div className="segmented" role="group" aria-label="First putt in feet">
            {FIRST_PUTT_BUCKETS.map((b) => (
              <button
                key={b.feet}
                type="button"
                aria-pressed={score.firstPutt === b.feet}
                aria-label={`${b.label.replace('<', 'under ')} feet`}
                onClick={() => onChange({ ...score, firstPutt: score.firstPutt === b.feet ? undefined : b.feet })}
              >{b.label}</button>
            ))}
          </div>
        </div>
      )}
      {!short && missedGreen(hole, score) && score.putts === 1 && (
        <div className="field-block">
          <span className="label">Up and down (chip or pitch on, then one putt)?</span>
          <div className="segmented" role="group" aria-label="Up and down">
            {([[true, 'Yes'], [false, 'No']] as const).map(([v, name]) => (
              <button
                key={name}
                type="button"
                aria-pressed={score.upDown === v}
                onClick={() => onChange({ ...score, upDown: score.upDown === v ? undefined : v })}
              >{name}</button>
            ))}
          </div>
        </div>
      )}
      {!short && moreContent}
    </div>
  )
}

/**
 * Keeps the extra answers in step with the score and putts. After a missed
 * green, a chip-in (no putts) is an up and down and two or more putts isn't,
 * so only a one-putt needs asking.
 */
function tidy(s: HoleScore, hole: Hole, prev: HoleScore): HoleScore {
  const out = { ...s }
  if (!out.putts) delete out.firstPutt
  if (!missedGreen(hole, out)) delete out.upDown
  else if (out.putts === 0) out.upDown = true
  else if ((out.putts ?? 0) >= 2) out.upDown = false
  else if (prev.putts !== 1 || !missedGreen(hole, prev)) delete out.upDown
  return out
}

/**
 * Number entry that shows "–" until something is entered. The first tap on
 * + or − steps from `start` (par for the score), so a bogey is one tap.
 * Tapping the number itself enters `start`.
 */
export function Stepper(props: {
  label: string
  value?: number
  start: number
  min: number
  max?: number
  /** The label is only read out (the row already names it). */
  hideLabel?: boolean
  /** Put the label small under the number, for a slim row. */
  stacked?: boolean
  /** A likely value, drawn as a question until it's tapped. */
  hint?: number
  onChange: (v: number | undefined) => void
}) {
  const v = props.value
  const clamp = (n: number) => Math.max(props.min, props.max !== undefined ? Math.min(props.max, n) : n)
  // Buzz only when the number actually changes.
  const set = (n: number | undefined) => {
    if (n !== v) tap()
    props.onChange(n)
  }
  const hint = v === undefined ? props.hint : undefined
  const start = hint ?? props.start
  const down = () => {
    if (v === undefined) set(clamp(start - 1))
    else if (v <= props.min) set(undefined)
    else set(v - 1)
  }
  const up = () => set(clamp(v === undefined ? start + 1 : v + 1))
  return (
    <div className={props.stacked ? 'stepper stacked' : 'stepper'}>
      {!props.stacked && <span className={props.hideLabel ? 'visually-hidden' : 'label'}>{props.label}</span>}
      <div>
        <button type="button" className="round-btn" aria-label={`Less ${props.label}`} onClick={down}>−</button>
        <button
          type="button"
          className={hint !== undefined ? 'val hinted' : v === undefined ? 'val empty' : 'val'}
          aria-label={hint !== undefined ? `${props.label}, probably ${hint}, tap to keep it` : v === undefined ? `${props.label} not entered, tap for ${start}` : `${props.label} ${v}`}
          onClick={() => v === undefined && props.onChange(clamp(start))}
        >
          {v ?? (hint !== undefined ? `${hint}?` : '–')}
          {props.stacked && <span className="label" aria-hidden="true">{props.label}</span>}
        </button>
        <button type="button" className="round-btn" aria-label={`More ${props.label}`} onClick={up}>+</button>
      </div>
    </div>
  )
}
