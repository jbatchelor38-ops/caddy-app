import type { GreenRead } from '../domain/green'
import { HAZARD_NAMES } from '../domain/strategy'
import type { Units } from '../domain/types'
import { displayYards, inUnits } from './format'

/** Green View: how far the pin is, where it sits, and where to land it. */
export function GreenPanel({ rules, read, toPin, units, onReset, onDone }: {
  /** Tournament Mode: where the pin is, and nothing about where to land it. */
  rules?: boolean
  read: GreenRead
  /** Yards from you to the pin; missing without a sure position. */
  toPin?: number
  units: Units
  onReset: () => void
  onDone: () => void
}) {
  const d = (y: number) => displayYards(y, units)
  const spots = [
    Math.abs(read.past) >= 1.5 ? `${d(Math.abs(read.past))} ${read.past > 0 ? 'past' : 'short of'} the middle` : '',
    Math.abs(read.across) >= 1.5 ? `${d(Math.abs(read.across))} ${read.across > 0 ? 'right' : 'left'}` : '',
  ].filter(Boolean)
  return (
    <div className="green-panel">
      <div className="green-top">
        <div className="stack">
          <span className="label">To the pin</span>
          <b className="green-num">{toPin === undefined ? '\u2013' : inUnits(toPin, units)}</b>
        </div>
        <div className="stack green-where">
          <span>{read.moved ? (spots.length ? `Pin is ${spots.join(', ')}` : 'Pin is in the middle') : 'Pin is set to the middle'}</span>
          {read.depth !== undefined && read.pinOn !== undefined && (
            <span className="secondary small">{d(read.pinOn)} on, green is {inUnits(read.depth, units)} deep</span>
          )}
        </div>
      </div>
      {!rules && <p className="green-advice"><i className="safe-dot" aria-hidden="true" />{read.advice}</p>}
      {read.trouble.length > 0 && (
        <p className="hazard-line">
          {read.trouble.map((t) => (
            <span key={t.side + t.kind}><i className={`hz hz-${t.kind}`} aria-hidden="true" /> {HAZARD_NAMES[t.kind]} {t.side}</span>
          ))}
        </p>
      )}
      <p className="footnote">Tap the green or drag the flag to move the pin.{rules ? '' : ' The gold ring is a rule of thumb, and it doesn’t read putts.'}</p>
      <div className="btn-row">
        <button type="button" className="btn-tinted" disabled={!read.moved} onClick={onReset}>Reset Pin</button>
        <button type="button" className="btn-filled" onClick={onDone}>Done</button>
      </div>
    </div>
  )
}
