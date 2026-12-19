import { useState } from 'react'
import { roundHoles, scoreName, toParLabel, totals, upDownResult } from '../domain/scoring'
import type { Course, HoleScore, Round } from '../domain/types'
import { withRound } from '../state/helpers'
import { holeView } from '../state/round'
import { useStore } from '../state/store'
import { ChevronLeft, ChevronRight } from './icons'
import { Debrief } from './Debrief'
import { ScoreEntry } from './ScoreEntry'

export function ScorecardScreen() {
  const { data, update } = useStore()
  const [viewId, setViewId] = useState<string | undefined>()
  const [confirmDelete, setConfirmDelete] = useState<string | undefined>()
  const [confirmFinish, setConfirmFinish] = useState(false)
  const active = data.rounds.find((r) => r.id === data.activeRoundId && !r.finishedAt)
  const shown = data.rounds.find((r) => r.id === viewId) ?? active
  const courseOf = (r: Round) => data.courses.find((c) => c.id === r.courseId)
  const past = data.rounds.filter((r) => r.finishedAt)

  if (!shown) {
    return (
      <div className="page">
        <header className="page-head">
          <h1 className="large-title">Scorecard</h1>
          <p className="secondary">Start a round on the Play tab.</p>
        </header>
        <PastRounds past={past} courseOf={courseOf} onOpen={setViewId} />
      </div>
    )
  }

  const course = courseOf(shown)
  const holes = roundHoles(shown, course)
  const all = totals(holes, shown.scores)
  const isActive = shown === active
  const ud = holes.map((h, i) => upDownResult(h, shown.scores[i] ?? {})).filter((v) => v !== undefined)
  const upDown = { made: ud.filter(Boolean).length, chances: ud.length }

  return (
    <div className="page">
      <header className="page-head">
        {!isActive && (
          <div className="nav-row"><button className="text-btn" onClick={() => setViewId(undefined)}><ChevronLeft size={22} /> Back</button></div>
        )}
        <div className="title-row">
          <div className="stack">
            <h1 className="large-title">Scorecard</h1>
            <span className="secondary">
              {shown.courseName}, {isActive ? `${shown.tee} tees` : new Date(shown.startedAt).toLocaleDateString()}
            </span>
          </div>
          <div className="stack end">
            <span className="to-par">{all.holesPlayed ? toParLabel(all.strokes, all.parPlayed) : '–'}</span>
            <span className="secondary small">{all.holesPlayed ? `thru ${all.holesPlayed}` : 'no scores yet'}</span>
          </div>
        </div>
      </header>

      {isActive && course && <CurrentHole round={shown} course={course} />}

      {!isActive && shown.finishedAt && <Debrief round={shown} course={course} />}

      <Card round={shown} course={course} onHole={isActive ? (i) => update((d) => withRound(d, { ...shown, current: i })) : undefined} />

      <div className="group stats">
        <div><span>{holes.length > 9 ? '18 holes' : 'Total'}</span><b>{all.strokes || '–'}</b></div>
        <div><span>Putts</span><b>{all.putts || '–'}</b></div>
        <div><span>Fairways</span><b>{all.fairwayChances ? `${all.fairwaysHit}/${all.fairwayChances}` : '–'}</b></div>
        <div><span>Greens</span><b>{all.girChances ? `${all.greensInReg}/${all.girChances}` : '–'}</b></div>
        <div><span>Up &amp; down</span><b>{upDown.chances ? `${upDown.made}/${upDown.chances}` : '–'}</b></div>
        <div><span>Penalties</span><b>{all.penalties || '–'}</b></div>
      </div>

      {isActive &&
        (confirmFinish ? (
          <div className="group confirm">
            <p>Finish this round? You won't be able to change its scores after.</p>
            <div className="btn-row">
              <button
                className="btn-filled"
                onClick={() => {
                  setConfirmFinish(false)
                  update((d) => ({ ...withRound(d, { ...shown, finishedAt: Date.now() }), activeRoundId: undefined }))
                  // Straight to the debrief.
                  setViewId(shown.id)
                }}
              >Finish</button>
              <button className="btn-tinted" onClick={() => setConfirmFinish(false)}>Keep Playing</button>
            </div>
          </div>
        ) : (
          <button className="btn-filled" onClick={() => setConfirmFinish(true)}>Finish Round…</button>
        ))}

      <div className="group spaced">
        {confirmDelete === shown.id ? (
          <div className="confirm">
            <p>Delete this round for good?</p>
            <div className="btn-row">
              <button
                className="btn-destructive"
                onClick={() => {
                  update((d) => ({
                    ...d,
                    rounds: d.rounds.filter((r) => r.id !== shown.id),
                    activeRoundId: d.activeRoundId === shown.id ? undefined : d.activeRoundId,
                  }))
                  setViewId(undefined)
                  setConfirmDelete(undefined)
                }}
              >Delete</button>
              <button className="btn-tinted" onClick={() => setConfirmDelete(undefined)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button className="row-item destructive" onClick={() => setConfirmDelete(shown.id)}>Delete Round</button>
        )}
      </div>

      {isActive && <PastRounds past={past} courseOf={courseOf} onOpen={setViewId} />}
    </div>
  )
}

function CurrentHole({ round, course }: { round: Round; course: Course }) {
  const { update } = useStore()
  const { holes, idx, hole } = holeView(round, course)
  const score = round.scores[idx] ?? {}
  const setScore = (s: HoleScore) => {
    const scores = round.scores.slice()
    scores[idx] = s
    update((d) => withRound(d, { ...round, scores }))
  }
  const go = (i: number) => update((d) => withRound(d, { ...round, current: i }))
  return (
    <div className="card">
      <div className="card-head">
        <button className="round-btn" disabled={idx === 0} onClick={() => go(idx - 1)} aria-label="Previous hole"><ChevronLeft /></button>
        <div className="stack center">
          <span className="card-title">Hole {idx + 1}</span>
          <span className="secondary small">Par {hole.par}</span>
        </div>
        <button className="round-btn" disabled={idx === holes.length - 1} onClick={() => go(idx + 1)} aria-label="Next hole"><ChevronRight /></button>
      </div>
      <ScoreEntry hole={hole} score={score} onChange={setScore} />
    </div>
  )
}

function Card({ round, course, onHole }: { round: Round; course?: Course; onHole?: (i: number) => void }) {
  const holes = roundHoles(round, course)
  const halves = holes.length > 9 ? [[0, 9], [9, 18]] : [[0, holes.length]]
  return (
    <>
      {halves.map(([a, b], hi) => {
        const t = totals(holes, round.scores, a, b)
        const name = course?.nines[round.nineOrder[hi]]?.name ?? (hi ? 'In' : 'Out')
        return (
          <div key={a} className="group table-wrap">
            <table className="sc">
              <caption>{name}</caption>
              <thead>
                <tr><th scope="col">Hole</th><th scope="col">Par</th><th scope="col">Score</th><th scope="col">Putts</th></tr>
              </thead>
              <tbody>
                {holes.slice(a, b).map((h, i) => {
                  const n = a + i
                  const s = round.scores[n] ?? {}
                  const current = onHole && round.current === n
                  return (
                    <tr key={n} className={current ? 'current' : undefined}>
                      <th scope="row">
                        {onHole ? (
                          <button className="cell-btn" onClick={() => onHole(n)} aria-label={`Go to hole ${n + 1}`}>{n + 1}</button>
                        ) : n + 1}
                      </th>
                      <td className="secondary">{h.par}</td>
                      <td>{s.strokes ? <span className={`sn ${scoreName(s.strokes, h.par)}`}>{s.strokes}</span> : ''}</td>
                      <td>{s.putts ?? ''}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr><th scope="row">{hi ? 'In' : 'Out'}</th><td>{t.par}</td><td>{t.strokes || ''}</td><td>{t.putts || ''}</td></tr>
              </tfoot>
            </table>
          </div>
        )
      })}
    </>
  )
}

function PastRounds({ past, courseOf, onOpen }: { past: Round[]; courseOf: (r: Round) => Course | undefined; onOpen: (id: string) => void }) {
  return (
    <>
      <span className="group-label">Past Rounds</span>
      {past.length === 0 ? (
        <p className="footnote">No finished rounds yet.</p>
      ) : (
        <div className="group">
          {past.map((r) => {
            const t = totals(roundHoles(r, courseOf(r)), r.scores)
            return (
              <button key={r.id} className="row-item link" onClick={() => onOpen(r.id)}>
                <span className="stack">
                  <span>{r.courseName}</span>
                  <span className="secondary small">
                    {new Date(r.startedAt).toLocaleDateString()} · {r.nineOrder.map((n) => courseOf(r)?.nines[n]?.name).join(' / ')}
                  </span>
                </span>
                <b>
                  {t.strokes || '–'}
                  {t.holesPlayed ? <span className="secondary small"> {toParLabel(t.strokes, t.parPlayed)}</span> : null}
                </b>
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}
