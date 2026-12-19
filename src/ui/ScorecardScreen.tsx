import { useState } from 'react'
import { roundHoles, scoreName, toParLabel, totals } from '../domain/scoring'
import type { Course, Hole, Round } from '../domain/types'
import { useStore } from '../state/store'
import { withRound } from '../state/helpers'

export function ScorecardScreen({ onOpenHole }: { onOpenHole: (i: number) => void }) {
  const { data, update } = useStore()
  const [viewId, setViewId] = useState<string | undefined>()
  const [confirmDelete, setConfirmDelete] = useState<string | undefined>()
  const [confirmFinish, setConfirmFinish] = useState(false)
  const active = data.rounds.find((r) => r.id === data.activeRoundId && !r.finishedAt)
  const shown = data.rounds.find((r) => r.id === viewId) ?? active
  const courseOf = (r: Round) => data.courses.find((c) => c.id === r.courseId)
  const past = data.rounds.filter((r) => r.finishedAt)

  return (
    <div className="page">
      {shown ? (
        <>
          <h1>{shown.courseName}</h1>
          <p className="hint">
            {new Date(shown.startedAt).toLocaleDateString()} · {shown.tee} tees
            {shown === active ? ' · in progress' : ''}
          </p>
          <Card
            round={shown}
            course={courseOf(shown)}
            onHole={shown === active ? onOpenHole : undefined}
          />
          {shown === active ? (
            confirmFinish ? (
              <div className="confirm">
                <p>Finish this round? You won't be able to change its scores after.</p>
                <div className="row">
                  <button
                    className="primary"
                    onClick={() => {
                      setConfirmFinish(false)
                      update((d) => ({
                        ...withRound(d, { ...shown, finishedAt: Date.now() }),
                        activeRoundId: undefined,
                      }))
                    }}
                  >Yes, finish</button>
                  <button onClick={() => setConfirmFinish(false)}>Keep playing</button>
                </div>
              </div>
            ) : (
              <button className="primary big" onClick={() => setConfirmFinish(true)}>Finish round…</button>
            )
          ) : (
            <button onClick={() => setViewId(undefined)}>Close</button>
          )}
          <div className="row spaced">
            {confirmDelete === shown.id ? (
              <>
                <button
                  className="danger"
                  onClick={() => {
                    update((d) => ({
                      ...d,
                      rounds: d.rounds.filter((r) => r.id !== shown.id),
                      activeRoundId: d.activeRoundId === shown.id ? undefined : d.activeRoundId,
                    }))
                    setViewId(undefined)
                    setConfirmDelete(undefined)
                  }}
                >Delete this round for good</button>
                <button onClick={() => setConfirmDelete(undefined)}>Cancel</button>
              </>
            ) : (
              <button className="quiet" onClick={() => setConfirmDelete(shown.id)}>Delete round</button>
            )}
          </div>
        </>
      ) : (
        <>
          <h1>Scorecard</h1>
          <p className="hint">Start a round on the Play tab.</p>
        </>
      )}

      <h2>Past rounds</h2>
      {past.length === 0 && <p className="hint">No finished rounds yet.</p>}
      <ul className="list">
        {past.map((r) => {
          const holes = roundHoles(r, courseOf(r))
          const t = totals(holes, r.scores)
          return (
            <li key={r.id}>
              <button className="list-item" onClick={() => setViewId(r.id)}>
                <span>
                  {new Date(r.startedAt).toLocaleDateString()} · {r.courseName}
                  <small> {r.nineOrder.map((n) => courseOf(r)?.nines[n]?.name).join(' / ')}</small>
                </span>
                <b>
                  {t.strokes || '–'}
                  {t.holesPlayed ? <small> ({toParLabel(t.strokes, t.parPlayed)})</small> : null}
                </b>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Card({ round, course, onHole }: { round: Round; course?: Course; onHole?: (i: number) => void }) {
  const holes = roundHoles(round, course)
  const halves = holes.length > 9 ? [[0, 9], [9, 18]] : [[0, holes.length]]
  const all = totals(holes, round.scores)
  return (
    <div className="card">
      {halves.map(([a, b], hi) => {
        const t = totals(holes, round.scores, a, b)
        const name = course?.nines[round.nineOrder[hi]]?.name ?? (hi ? 'In' : 'Out')
        return (
          <table key={a} className="sc">
            <tbody>
              <tr className="head">
                <th>{name}</th>
                {holes.slice(a, b).map((_, i) => (
                  <th key={i}>
                    <button className="cell-btn" disabled={!onHole} onClick={() => onHole?.(a + i)}>{a + i + 1}</button>
                  </th>
                ))}
                <th>Tot</th>
              </tr>
              <Row label="Par" holes={holes} a={a} b={b} get={(h) => h.par} total={t.par} />
              <Row label="Hcp" holes={holes} a={a} b={b} get={(h) => h.handicap} />
              <tr>
                <th>Score</th>
                {holes.slice(a, b).map((h, i) => {
                  const s = round.scores[a + i]?.strokes
                  return (
                    <td key={i}>
                      {s ? <span className={`sn ${scoreName(s, h.par)}`}>{s}</span> : ''}
                    </td>
                  )
                })}
                <td><b>{t.strokes || ''}</b></td>
              </tr>
              <tr>
                <th>Putts</th>
                {holes.slice(a, b).map((_, i) => (
                  <td key={i}>{round.scores[a + i]?.putts ?? ''}</td>
                ))}
                <td>{t.putts || ''}</td>
              </tr>
              <tr>
                <th>Pen.</th>
                {holes.slice(a, b).map((_, i) => (
                  <td key={i}>{round.scores[a + i]?.penalties ?? ''}</td>
                ))}
                <td>{t.penalties || ''}</td>
              </tr>
            </tbody>
          </table>
        )
      })}
      <div className="stats">
        <div><span>{holes.length > 9 ? '18-hole total' : 'Total'}</span><b>{all.strokes || '–'}</b></div>
        <div><span>To par</span><b>{all.holesPlayed ? toParLabel(all.strokes, all.parPlayed) : '–'}</b></div>
        <div><span>Putts</span><b>{all.putts || '–'}</b></div>
        <div><span>Fairways</span><b>{all.fairwayChances ? `${all.fairwaysHit}/${all.fairwayChances}` : '–'}</b></div>
        <div><span>Greens</span><b>{all.girChances ? `${all.greensInReg}/${all.girChances}` : '–'}</b></div>
        <div><span>Penalties</span><b>{all.penalties || '–'}</b></div>
      </div>
    </div>
  )
}

function Row(props: { label: string; holes: Hole[]; a: number; b: number; get: (h: Hole) => number | undefined; total?: number }) {
  return (
    <tr>
      <th>{props.label}</th>
      {props.holes.slice(props.a, props.b).map((h, i) => (
        <td key={i}>{props.get(h) ?? ''}</td>
      ))}
      <td>{props.total ?? ''}</td>
    </tr>
  )
}
