import { hazardLabel } from '../domain/strategy'
import type { HazardRead } from '../domain/strategy'
import type { Units } from '../domain/types'
import { displayYards as fmt, inUnits } from './format'

/** The mapped trouble on this shot, with what it takes to reach and clear it. */
export function HazardList({ hazards, units, title = 'Trouble ahead' }: { hazards: HazardRead[]; units: Units; title?: string }) {
  if (!hazards.length) return null
  const d = (y: number) => fmt(y, units)
  return (
    <>
      <span className="group-label">{title}</span>
      <div className="group">
        {hazards.map((r) => (
          <div key={r.hazard.id} className="row-item hazard-row">
            <span className="stack">
              <span><i className={`hz hz-${r.hazard.kind}`} aria-hidden="true" /> {hazardLabel(r)}</span>
              {r.side === 'across' ? (
                <span className="secondary small">{d(r.reachPlays ?? r.reach)} to reach{r.reachPlays !== undefined ? ' today' : ''}</span>
              ) : (
                <span className="secondary small">{r.alongside ? 'Beside you now' : r.spot ? 'One spot' : `Starts ${d(r.reach)}`}</span>
              )}
            </span>
            {r.side === 'across' ? (
              <span className="stack end">
                <b>{inUnits(r.clearPlays ?? r.clear, units)}</b>
                <span className="secondary small">{r.clearPlays !== undefined ? `to clear today (${d(r.clear)})` : 'to clear'}</span>
              </span>
            ) : (
              <span className="stack end">
                <b>{inUnits(r.spot ? r.reach : r.clear, units)}</b>
                <span className="secondary small">{r.spot ? 'to it' : 'ends'}</span>
              </span>
            )}
          </div>
        ))}
      </div>
      <p className="footnote">
        {hazards.some((r) => r.side === 'across' && r.clearPlays !== undefined) ? 'Today counts the wind and temperature. ' : ''}
        Across your line: to its near and far banks on your line. Beside it: to where it starts and ends.
      </p>
    </>
  )
}
