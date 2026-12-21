import { useState } from 'react'
import { progressLabel, roundHoles, scoreName, toParLabel, totals, upDownResult } from '../domain/scoring'
import type { Course, HoleScore, Round } from '../domain/types'
import { withRound } from '../state/helpers'
import { holeView } from '../state/round'
import { useStore } from '../state/store'
import { ChevronLeft, ChevronRight, NoteIcon, ShareIcon } from './icons'
import { CaddyLogSheet, LogRow } from './CaddyLog'
import { GroupScores } from './GroupScores'
import { RecapCard } from './RecapCard'
import { deleteRound, playerTotal, roundLog } from '../state/log'
import { unitShort } from './format'
import { Debrief } from './Debrief'
import { SafeBoundary } from './SafeBoundary'
import { PastRoundCard, RoundHistory } from './RoundHistory'
import { ScoreEntry } from './ScoreEntry'

export function ScorecardScreen({ onPlay, onCourses }: { onPlay?: () => void; onCourses?: () => void } = {}) {
  const { data, update } = useStore()
  const [viewId, setViewId] = useState<string | undefined>()
  const [confirmDelete, setConfirmDelete] = useState<string | undefined>()
  const [confirmFinish, setConfirmFinish] = useState(false)
  const [recap, setRecap] = useState(false)
  const active = data.rounds.find((r) => r.id === data.activeRoundId && !r.finishedAt)
  const shown = data.rounds.find((r) => r.id === viewId) ?? active
  const [pastId, setPastId] = useState<string | undefined>()
  const courseOf = (r: Round) => data.courses.find((c) => c.id === r.courseId)
  const imported = data.history.find((h) => h.id === pastId)
  const history = <RoundHistory onOpenApp={(id) => { setPastId(undefined); setViewId(id) }} onOpenPast={setPastId} />

  // The app's settings, reachable before, during and after a round. (My Game lives on the Game tab.)
  const more = onCourses && (
    <div className="group spaced">
      <button className="row-item link" onClick={onCourses}>
        <span>Courses &amp; Settings</span>
        <ChevronRight size={16} />
      </button>
    </div>
  )

  if (imported) return <PastRoundCard past={imported} onBack={() => setPastId(undefined)} />
  if (recap && shown?.finishedAt) return <RecapCard round={shown} course={courseOf(shown)} onBack={() => setRecap(false)} />

  if (!shown) {
    return (
      <div className="page">
        <header className="page-head">
          <div className="stack">
            <h1 className="large-title">Scorecard</h1>
            <span className="secondary">No round going</span>
          </div>
          {/* Sits in the band beside the status pill, so the past rounds start higher. */}
          {onPlay && (
            <div className="head-row">
              <button className="btn-pill" onClick={onPlay}>Set Up a Round</button>
            </div>
          )}
        </header>
        {history}
        {more}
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
        <div className="stack">
          <h1 className="large-title">Scorecard</h1>
          <span className="secondary">
            {shown.courseName}, {isActive ? `${shown.tee} tees` : new Date(shown.startedAt).toLocaleDateString()}
          </span>
        </div>
        <div className="head-row">
          <div className="chips">
            {all.holesPlayed ? (
              <>
                <span className="chip accent">{toParLabel(all.strokes, all.parPlayed)}</span>
                <span className="chip">{all.strokes} strokes</span>
                <span className="chip">{progressLabel(holes, shown.scores, !isActive)}</span>
              </>
            ) : (
              <span className="chip">No scores yet</span>
            )}
          </div>
        </div>
      </header>

      {isActive && course && <CurrentHole round={shown} course={course} />}

      {!isActive && shown.finishedAt && all.holesPlayed > 0 && (
        <button className="btn-filled" onClick={() => setRecap(true)}><ShareIcon /> Share Recap Card</button>
      )}

      {!isActive && shown.finishedAt && (
        <SafeBoundary message="The debrief couldn\u2019t be worked out for this round. Your scores are fine.">
          <Debrief round={shown} course={course} />
        </SafeBoundary>
      )}

      {!isActive && <RoundLog roundId={shown.id} />}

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
            <p>Delete this round for good? Its Caddy Log notes go with it.</p>
            <div className="btn-row">
              <button
                className="btn-destructive"
                onClick={() => {
                  update((d) => deleteRound(d, shown.id))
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

      {isActive && history}
      {isActive && more}
    </div>
  )
}

function CurrentHole({ round, course }: { round: Round; course: Course }) {
  const { update } = useStore()
  const [logOpen, setLogOpen] = useState(false)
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
      <button className="btn-tinted" onClick={() => setLogOpen(true)}><NoteIcon /> Caddy Log for This Hole</button>
      <GroupScores round={round} idx={idx} hole={hole} holes={holes} />
      {logOpen && <CaddyLogSheet round={round} course={course} hole={idx + 1} par={hole.par} onClose={() => setLogOpen(false)} />}
    </div>
  )
}

/** A finished round's Caddy Log, hole by hole. */
function RoundLog({ roundId }: { roundId: string }) {
  const { data } = useStore()
  const notes = roundLog(data, roundId)
  if (!notes.length) return null
  const units = data.settings.units
  const fmt = (y: number) => `${units === 'yards' ? Math.round(y) : Math.round(y * 0.9144)} ${unitShort(units)}`
  const holes = [...new Set(notes.map((e) => e.hole))].sort((a, b) => a - b)
  return (
    <>
      <h2 className="group-label">Caddy Log · {notes.length} note{notes.length === 1 ? '' : 's'}</h2>
      {holes.map((h) => (
        <div key={h} className="group log-hole">
          <span className="log-hole-num">Hole {h}</span>
          {notes.filter((e) => e.hole === h).map((e) => <LogRow key={e.id} entry={e} fmt={fmt} />)}
        </div>
      ))}
    </>
  )
}

/** A score with the classic scorecard marking: circle for birdie, square for bogey, none for par. */
function Mark({ v, par }: { v?: number | null; par: number }) {
  if (!v) return null
  const name = scoreName(v, par)
  // The marking is drawn, so screen readers hear the name too.
  const spoken = { eagle: 'eagle or better', birdie: 'birdie', par: 'par', bogey: 'bogey', double: 'double bogey', triple: 'triple bogey or worse' }[name]
  return <span className={`sn ${name}`}>{v}<span className="visually-hidden">, {spoken}</span></span>
}

/** Laid out like a paper scorecard: holes across, one row each for par, you, putts and your group. */
function Card({ round, course, onHole }: { round: Round; course?: Course; onHole?: (i: number) => void }) {
  const holes = roundHoles(round, course)
  const group = round.group ?? []
  const first = (n: string) => n.split(/\s+/)[0]
  const halves = holes.length > 9 ? [[0, 9], [9, 18]] : [[0, holes.length]]
  const all = totals(holes, round.scores)
  const marked = round.scores.some((s, i) => s?.strokes && holes[i] && s.strokes !== holes[i].par) ||
    group.some((p) => p.strokes.some((v, i) => v && holes[i] && v !== holes[i].par))
  return (
    <>
      {halves.map(([a, b], hi) => {
        const t = totals(holes, round.scores, a, b)
        const name = course?.nines[round.nineOrder[hi]]?.name ?? (hi ? 'Back nine' : 'Front nine')
        const sumLabel = holes.length > 9 ? (hi ? 'In' : 'Out') : 'Tot'
        const last = hi === halves.length - 1 && halves.length > 1
        const range = holes.slice(a, b).map((h, i) => ({ h, n: a + i }))
        const cur = (n: number) => (onHole && round.current === n ? 'current' : undefined)
        return (
          <div key={a} className="group table-wrap">
            <table className="sc across card-grid">
              <caption>{name}</caption>
              <tbody>
                <tr className="head">
                  <th scope="row">Hole</th>
                  {range.map(({ n }) => (
                    <th key={n} scope="col" className={cur(n)}>
                      {onHole ? (
                        <button className="cell-btn" onClick={() => onHole(n)} aria-label={`Go to hole ${n + 1}`}>{n + 1}</button>
                      ) : n + 1}
                    </th>
                  ))}
                  <th scope="col" className="sum">{sumLabel}</th>
                  {last && <th scope="col" className="sum">Tot</th>}
                </tr>
                <tr className="par">
                  <th scope="row">Par</th>
                  {range.map(({ h, n }) => <td key={n} className={cur(n)}>{h.par}</td>)}
                  <td className="sum">{t.par}</td>
                  {last && <td className="sum">{totals(holes, round.scores).par}</td>}
                </tr>
                <tr className="you">
                  <th scope="row">{group.length ? 'You' : 'Score'}</th>
                  {range.map(({ h, n }) => <td key={n} className={cur(n)}><Mark v={round.scores[n]?.strokes} par={h.par} /></td>)}
                  <td className="sum">{t.strokes || ''}</td>
                  {last && <td className="sum">{all.strokes || ''}</td>}
                </tr>
                <tr className="putts">
                  <th scope="row">Putts</th>
                  {range.map(({ n }) => <td key={n} className={cur(n)}>{round.scores[n]?.putts ?? ''}</td>)}
                  <td className="sum">{t.putts || ''}</td>
                  {last && <td className="sum">{all.putts || ''}</td>}
                </tr>
                {group.map((p) => (
                  <tr key={p.id} className="player">
                    <th scope="row" className="player-name" title={p.name}>{first(p.name)}</th>
                    {range.map(({ h, n }) => <td key={n} className={cur(n)}><Mark v={p.strokes[n]} par={h.par} /></td>)}
                    <td className="sum">{playerTotal(p, a, b).strokes || ''}</td>
                    {last && <td className="sum">{playerTotal(p, 0, holes.length).strokes || ''}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
      {marked && (
        <p className="sc-key" aria-label="Score markings: two circles eagle, circle birdie, no mark par, square bogey, two squares double bogey, filled square triple or worse">
          <span><i className="sn eagle" />Eagle</span>
          <span><i className="sn birdie" />Birdie</span>
          <span><i className="sn bogey" />Bogey</span>
          <span><i className="sn double" />Double</span>
          <span><i className="sn triple" />Triple+</span>
        </p>
      )}
    </>
  )
}
