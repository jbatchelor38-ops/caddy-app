import { LIE_NAMES, LIES, STANCES } from '../domain/lie'
import type { BallLie, Stance } from '../domain/types'
import type { Ball } from '../state/ball'

type SetLie = (lie: BallLie | undefined, stance: Stance | undefined) => void

function LieOptions() {
  return <>{LIES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</>
}

/** The lie as one small menu beside the caddy's line on the map. Never needed: leave it and nothing changes. */
export function LiePill({ ball, setLie }: { ball: Ball; setLie: SetLie }) {
  return (
    <select
      className="club-pick lie-pill"
      aria-label="Lie: where your ball is sitting"
      value={ball.lie ?? ''}
      // As wide as the word it shows, not the longest one in the menu.
      style={{ width: `calc(${(ball.lie ? LIE_NAMES[ball.lie] : 'Lie').length}ch + 38px)` }}
      onChange={(e) => setLie((e.target.value || undefined) as BallLie | undefined, ball.stance)}
    >
      <option value="">Lie</option>
      <LieOptions />
    </select>
  )
}

/** The lie and the slope, on the Caddy tab. */
export function LieRows({ ball, setLie }: { ball: Ball; setLie: SetLie }) {
  return (
    <div className="group">
      <label className="row-item">
        <span>Lie</span>
        <select value={ball.lie ?? ''} onChange={(e) => setLie((e.target.value || undefined) as BallLie | undefined, ball.stance)}>
          <option value="">Not Set</option>
          <LieOptions />
        </select>
      </label>
      {ball.lie !== 'tee' && (
        <label className="row-item">
          <span>Slope</span>
          <select value={ball.stance ?? ''} onChange={(e) => setLie(ball.lie, (e.target.value || undefined) as Stance | undefined)}>
            <option value="">Flat</option>
            {STANCES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
          </select>
        </label>
      )}
    </div>
  )
}
