import { useState } from 'react'
import { progressLabel, roundHoles, totals } from '../domain/scoring'
import type { Course, Round } from '../domain/types'
import { deleteRound } from '../state/log'
import { finishRound, underWay } from '../state/round'
import { useStore } from '../state/store'

/** Shown in place of the map when the round going is from another day: finish it, or go on. */
export function OldRound({ round, course, onKeep }: { round: Round; course: Course; onKeep: () => void }) {
  const { data, update } = useStore()
  const [asking, setAsking] = useState(false)
  const holes = roundHoles(round, course)
  const t = totals(holes, round.scores)
  const day = new Date(round.startedAt).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
  // Anything recorded is kept. Only a round with nothing in it can be thrown away here.
  const empty = !underWay(data, round) && !data.log.some((e) => e.roundId === round.id) && !round.group?.some((p) => p.strokes.some((s) => s !== null))
  return (
    <>
      <div className="photo-bg bg-play" aria-hidden="true" />
      <div className="page photo-scope new-round">
        <header className="page-head">
          <div className="stack">
            <h1 className="large-title">Still Playing?</h1>
            <span className="secondary">This round was never finished</span>
          </div>
        </header>
        <div className="group">
          <div className="row-item"><span>Course</span><b>{round.courseName}</b></div>
          <div className="row-item"><span>Started</span><b>{day}</b></div>
          <div className="row-item"><span>Scored</span><b>{t.holesPlayed ? `${t.strokes}, ${progressLabel(holes, round.scores, false)}` : 'No holes'}</b></div>
          {round.tournament && <div className="row-item"><span>Tournament Mode</span><b>On</b></div>}
        </div>
        {asking ? (
          <div className="group confirm" role="alert">
            <p>{empty ? 'Delete this round? Nothing was scored or tracked in it.' : 'Finish this round? Your scores are kept, and you can correct them later with Edit Round.'}</p>
            <div className="btn-row">
              <button className={empty ? 'btn-destructive' : 'btn-filled'} onClick={() => update((d) => (empty ? deleteRound(d, round.id) : finishRound(d, round.id)))}>{empty ? 'Delete' : 'Finish'}</button>
              <button className="btn-tinted" onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <button className="btn-filled" onClick={onKeep}>Keep Playing</button>
            <button className="btn-tinted" onClick={() => setAsking(true)}>{empty ? 'Delete Round\u2026' : 'Finish Round\u2026'}</button>
          </>
        )}
      </div>
    </>
  )
}
