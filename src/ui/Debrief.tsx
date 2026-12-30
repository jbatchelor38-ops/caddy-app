import { useMemo } from 'react'
import { SG_NAMES } from '../domain/debrief'
import { GAMES } from '../domain/practiceGames'
import { toParLabel } from '../domain/scoring'
import type { Course, Round } from '../domain/types'
import { useStore } from '../state/store'
import { roundDebrief } from '../state/plan'
import { ChevronRight } from './icons'

/** The caddy's look back at a finished round. */
export function Debrief({ round, course, shots = 0, onShots }: {
  round: Round
  course: Course | undefined
  /** How many shots were tracked, and a way to them. */
  shots?: number
  onShots?: () => void
}) {
  const { data } = useStore()
  const d = useMemo(() => roundDebrief(data, round, course), [data, round, course])

  if (!d.played) return null
  const c = d.counts
  const pct = (a: number, b: number) => (b ? `${a}/${b}` : '–')
  const vsTarget = d.target !== undefined ? d.strokes - d.target : undefined
  const best = d.best
  const game = d.practiceArea && GAMES.find((g) => g.area === d.practiceArea)
  const nineName = (i: number) => course?.nines[round.nineOrder[Math.floor(i / 9)]]?.name

  return (
    <>
      <h2 className="group-label">Round debrief</h2>
      <div className="group debrief">
        <div className="debrief-head">
          <b>{d.strokes}</b>
          <span>
            {toParLabel(d.strokes, d.par)} over {d.played} holes
            {vsTarget !== undefined && (
              <>
                <br />
                {vsTarget < 0 ? `${-vsTarget} better than` : vsTarget === 0 ? 'Right on' : `${vsTarget} over`} your net par of {d.target}
              </>
            )}
          </span>
        </div>
        <div className="stats debrief-stats">
          <div><span>Birdies+</span><b>{c.birdies}</b></div>
          <div><span>Pars</span><b>{c.pars}</b></div>
          <div><span>Bogeys</span><b>{c.bogeys}</b></div>
          <div><span>Double+</span><b>{c.doubles}</b></div>
          <div><span>Fairways</span><b>{pct(c.fairways.hit, c.fairways.chances)}</b></div>
          <div><span>Greens</span><b>{pct(c.greens.hit, c.greens.chances)}</b></div>
        </div>
      </div>

      {d.well.length > 0 && (
        <>
          <h2 className="group-label">What went well</h2>
          <ul className="group debrief-list">{d.well.map((w) => <li key={w}>{w}</li>)}</ul>
        </>
      )}

      {d.leaks.length > 0 && (
        <>
          <h2 className="group-label">Where the strokes went</h2>
          <div className="group">
            {d.leaks.map((l) => (
              <div key={l.title} className="row-item">
                <span className="stack"><span>{l.title}</span><span className="secondary small">{l.detail}</span></span>
                <b aria-label={`${l.strokes} ${l.strokes === 1 ? 'stroke' : 'strokes'}`}>+{l.strokes}</b>
              </div>
            ))}
          </div>
        </>
      )}

      {d.shots.length > 0 && (
        <>
          <h2 className="group-label">Your shots and notes</h2>
          <ul className="group debrief-list">{d.shots.map((w) => <li key={w}>{w}</li>)}</ul>
          {shots > 0 && onShots && (
            <div className="group">
              <button className="row-item link" onClick={onShots}>
                <span>{shots === 1 ? 'See Your Tracked Shot' : `See All ${shots} Tracked Shots`}</span>
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}

      {d.sg.length > 0 && (
        <>
          <h2 className="group-label">Against a typical {Math.round(d.index ?? 0)} handicap</h2>
          <div className="group">
            {d.sg.map((l) => (
              <div key={l.category} className="row-item">
                <span className="stack"><span>{SG_NAMES[l.category]}</span><span className="secondary small">{l.holes} holes measured</span></span>
                <b className={l.vsLevel >= 0 ? 'good' : 'bad'}>{l.vsLevel > 0 ? '+' : ''}{l.vsLevel}</b>
              </div>
            ))}
          </div>
          <p className="footnote">Strokes better (+) or worse (−) than golfers at your handicap, from one round, so treat it as a rough read.</p>
        </>
      )}

      {(d.practice || best) && (
        <div className="group debrief-notes">
          {best && (
            <p>
              <b>Best hole:</b> {nineName(best.index)} {best.hole.number}, {best.strokes} on a par {best.hole.par}
              {best.given ? ` where you get ${best.given === 1 ? 'a stroke' : `${best.given} strokes`}` : ''}
              {best.hole.handicap && best.hole.handicap <= 6 ? ', one of the hardest holes' : ''}.
            </p>
          )}
          {d.practice && <p><b>Practice before next time:</b> {d.practice}{game ? ` The ${game.name} game on the Caddy tab keeps score for you.` : ''}</p>}
        </div>
      )}
    </>
  )
}
