import type { FairwayResult, Hole, HoleScore } from '../domain/types'

export function ScoreEntry({ hole, score, onChange }: { hole: Hole; score: HoleScore; onChange: (s: HoleScore) => void }) {
  const fw: [FairwayResult, string][] = [['left', 'Left'], ['hit', 'Fairway'], ['right', 'Right']]
  return (
    <div className="score">
      <div className="score-row">
        <Stepper
          label="Score"
          value={score.strokes}
          start={hole.par}
          min={1}
          onChange={(v) =>
            onChange({ ...score, strokes: v, putts: v !== undefined && score.putts !== undefined ? Math.min(score.putts, v) : score.putts })
          }
        />
        <Stepper label="Putts" value={score.putts} start={2} min={0} max={score.strokes} onChange={(v) => onChange({ ...score, putts: v })} />
      </div>
      {hole.par > 3 && (
        <div className="field-block">
          <span className="label">Tee shot</span>
          <div className="segmented" role="group" aria-label="Tee shot">
            {fw.map(([f, name]) => (
              <button
                key={f}
                type="button"
                aria-pressed={score.fairway === f}
                onClick={() => onChange({ ...score, fairway: score.fairway === f ? undefined : f })}
              >{name}</button>
            ))}
          </div>
        </div>
      )}
      <div className="score-row single">
        <Stepper label="Penalties" value={score.penalties} start={0} min={0} onChange={(v) => onChange({ ...score, penalties: v || undefined })} />
      </div>
    </div>
  )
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
  onChange: (v: number | undefined) => void
}) {
  const v = props.value
  const clamp = (n: number) => Math.max(props.min, props.max !== undefined ? Math.min(props.max, n) : n)
  const down = () => {
    if (v === undefined) props.onChange(clamp(props.start - 1))
    else if (v <= props.min) props.onChange(undefined)
    else props.onChange(v - 1)
  }
  const up = () => props.onChange(clamp(v === undefined ? props.start + 1 : v + 1))
  return (
    <div className="stepper">
      <span className="label">{props.label}</span>
      <div>
        <button type="button" className="round-btn" aria-label={`Less ${props.label}`} onClick={down}>−</button>
        <button
          type="button"
          className={v === undefined ? 'val empty' : 'val'}
          aria-label={v === undefined ? `${props.label} not entered, tap for ${props.start}` : `${props.label} ${v}`}
          onClick={() => v === undefined && props.onChange(clamp(props.start))}
        >
          {v ?? '–'}
        </button>
        <button type="button" className="round-btn" aria-label={`More ${props.label}`} onClick={up}>+</button>
      </div>
    </div>
  )
}
