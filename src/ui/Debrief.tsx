import { useMemo } from 'react'
import { debriefRound, SG_NAMES } from '../domain/debrief'
import { courseHandicap, roundRating } from '../domain/handicap'
import { roundHoles, toParLabel } from '../domain/scoring'
import type { Course, Round } from '../domain/types'
import { useStore } from '../state/store'
import { roundSG, tracking } from '../state/tracking'

/** The caddy's look back at a finished round. */
export function Debrief({ round, course }: { round: Round; course: Course | undefined }) {
  const { data } = useStore()
  const d = useMemo(() => {
    const holes = roundHoles(round, course)
    const index = tracking(data).handicap.index
    const rating = roundRating(course, round)
    const courseStrokes = rating && index !== undefined ? courseHandicap(index, rating, round.nineOrder.length === 1 ? 9 : 18) : undefined
    return { ...debriefRound({ holes, scores: round.scores, sg: roundSG(data, round), courseStrokes, index }), index }
  }, [data, round, course])

  if (!d.played) return null
  const c = d.counts
  const pct = (a: number, b: number) => (b ? `${a}/${b}` : '–')
  const vsTarget = d.target !== undefined ? d.strokes - d.target : undefined
  const best = d.best
  const nineName = (i: number) => course?.nines[round.nineOrder[Math.floor(i / 9)]]?.name

  return (
    <>
      <span className="group-label">Round debrief</span>
      <div className="group debrief">
        <div className="debrief-head">
          <b>{d.strokes}</b>
          <span>
            {toParLabel(d.strokes, d.par)} over {d.played} holes
            {vsTarget !== undefined && (
              <>
                <br />
                {vsTarget < 0 ? `${-vsTarget} better than` : vsTarget === 0 ? 'Right on' : `${vsTarget} over`} your target of {d.target}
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

      {d.leaks.length > 0 && (
        <>
          <span className="group-label">Where the strokes went</span>
          <div className="group">
            {d.leaks.map((l) => (
              <div key={l.title} className="row-item">
                <span className="stack"><span>{l.title}</span><span className="secondary small">{l.detail}</span></span>
                <b>{l.strokes}</b>
              </div>
            ))}
          </div>
        </>
      )}

      {d.sg.length > 0 && (
        <>
          <span className="group-label">Against a typical {Math.round(d.index ?? 0)} handicap</span>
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
              {best.hole.handicap && best.hole.handicap <= 6 ? ', one of the hardest holes' : ''}.
            </p>
          )}
          {d.practice && <p><b>Practice before next time:</b> {d.practice}</p>}
        </div>
      )}
    </>
  )
}
