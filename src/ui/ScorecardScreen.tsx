import { useEffect, useState } from 'react'
import { goalLine, goalName, goalProgress } from '../domain/goal'
import { GoalRows } from './Goal'
import { progressLabel, roundHoles, toParLabel, totals, upDownResult } from '../domain/scoring'
import type { Course, HoleScore, Round } from '../domain/types'
import type { AppData } from '../state/data'
import { withRound } from '../state/helpers'
import { holeView, underWay } from '../state/round'
import { afterGap } from '../domain/tournament'
import { parsAreReal } from '../state/courseLibrary'
import { useStore } from '../state/store'
import { ChevronLeft, ChevronRight, NoteIcon, PencilIcon, ShareIcon } from './icons'
import { CaddyLogSheet, LogRow } from './CaddyLog'
import { BlankHoles } from './BlankHoles'
import { Card } from './CardGrid'
import { RoundEditor, keptDraftId, scrollToTop } from './RoundEditor'
import { GroupScores } from './GroupScores'
import { RecapCard } from './RecapCard'
import { ReplayScreen } from './ReplayScreen'
import { roundShots } from '../state/plan'
import { deleteRound, roundLog } from '../state/log'
import { draftOf, restoreOriginal, undoSave } from '../state/roundEdit'
import type { RoundDraft } from '../state/roundEdit'
import { unitShort } from './format'
import { Debrief, RoundHero } from './Debrief'
import { SafeBoundary } from './SafeBoundary'
import { PastRoundCard } from './PastRoundCard'
import { RoundHistory } from './RoundHistory'
import { ScoreEntry } from './ScoreEntry'
import { FillInDetails } from './RoundDetails'
import { UndoCard } from './UndoCard'
import { TournamentRow, TournamentStory } from './Tournament'

export function ScorecardScreen({ onPlay, onCourses }: { onPlay?: () => void; onCourses?: () => void } = {}) {
  const { data, update } = useStore()
  // Coming back to an unfinished correction (after a look at another tab) picks it up where it was.
  const [viewId, setViewId] = useState<string | undefined>(keptDraftId)
  const [editing, setEditing] = useState(() => Boolean(keptDraftId()))
  const [undo, setUndo] = useState<Undo | undefined>(lastUndo)
  const [confirmOriginal, setConfirmOriginal] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | undefined>()
  const [confirmFinish, setConfirmFinish] = useState(false)
  const [recap, setRecap] = useState(false)
  const [replay, setReplay] = useState(false)
  // After a save, a restore or a delete, show the Undo card at the top.
  useEffect(() => { if (undo) scrollToTop() }, [undo])
  const active = data.rounds.find((r) => r.id === data.activeRoundId && !r.finishedAt)
  const shown = data.rounds.find((r) => r.id === viewId) ?? active
  const [pastId, setPastId] = useState<string | undefined>()
  const [filling, setFilling] = useState(false)
  const courseOf = (r: Round) => data.courses.find((c) => c.id === r.courseId)
  const imported = data.history.find((h) => h.id === pastId)
  const offerUndo = (u: Undo | undefined) => setUndo((lastUndo = u))
  const history = <RoundHistory onOpenApp={(id) => { setPastId(undefined); setViewId(id); if (undo?.kind === 'delete') offerUndo(undefined) }} onOpenPast={setPastId} onFillIn={() => setFilling(true)} />

  // The app's settings, reachable before, during and after a round. (My Game lives on the Game tab.)
  const more = onCourses && (
    <div className="group spaced">
      <button className="row-item link" onClick={onCourses}>
        <span>Courses &amp; Settings</span>
        <ChevronRight size={16} />
      </button>
    </div>
  )

  if (filling) return <FillInDetails onBack={() => setFilling(false)} />
  if (imported) return <PastRoundCard past={imported} onBack={() => setPastId(undefined)} />
  if (editing && shown?.finishedAt) {
    return (
      <RoundEditor
        key={shown.id}
        round={shown}
        onDone={(before) => {
          setEditing(false)
          if (before) offerUndo({ kind: 'edit', id: shown.id, before })
        }}
      />
    )
  }
  if (recap && shown?.finishedAt) return <RecapCard round={shown} course={courseOf(shown)} shots={roundShots(data, shown.id).length} onShots={() => { setRecap(false); setReplay(true) }} onBack={() => setRecap(false)} />

  if (replay && shown && !(shown === active && shown.tournament)) return <ReplayScreen round={shown} live={shown === active} course={courseOf(shown)} onBack={() => setReplay(false)} />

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
        {undo?.kind === 'delete' && (
          <UndoCard text="Round deleted." onUndo={() => { update(undo.putBack); offerUndo(undefined) }} />
        )}
        {history}
        {more}
      </div>
    )
  }

  const course = courseOf(shown)
  const holes = roundHoles(shown, course)
  const all = totals(holes, shown.scores)
  const isActive = shown === active
  // In Tournament Mode this round's shots are only recorded, for after it.
  const tracked = isActive && shown.tournament ? [] : roundShots(data, shown.id)
  const realPars = parsAreReal(shown, course)
  const ud = holes.map((h, i) => upDownResult(h, shown.scores[i] ?? {})).filter((v) => v !== undefined)
  const reached = shown.goal && goalProgress(shown.goal, holes, shown.scores)
  const upDown = { made: ud.filter(Boolean).length, chances: ud.length }

  const share = <button className="row-item link" onClick={() => setRecap(true)}><span>Share Recap Card</span><ShareIcon /></button>
  /** Finished, with something on the card to look back at. */
  const done = !isActive && Boolean(shown.finishedAt) && all.holesPlayed > 0
  const stats = (
      <div className={done ? 'group stats five' : 'group stats'}>
        {!done && <div><span>{holes.length > 9 ? '18 holes' : 'Total'}</span><b>{(!(isActive && shown.quiet) && all.strokes) || '–'}</b></div>}
        <div><span>Putts</span><b>{all.putts || '–'}</b></div>
        <div><span>Fairways</span><b>{all.fairwayChances ? `${all.fairwaysHit}/${all.fairwayChances}` : '–'}</b></div>
        <div><span>Greens</span><b>{all.girChances ? `${all.greensInReg}/${all.girChances}` : '–'}</b></div>
        <div><span>Up &amp; down</span><b>{upDown.chances ? `${upDown.made}/${upDown.chances}` : '–'}</b></div>
        <div><span>Penalties</span><b>{all.penalties || '–'}</b></div>
      </div>
  )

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
            {(isActive ? shown.tournament : shown.tournament || shown.tournamentLog) && <span className={isActive ? 'chip on' : 'chip'}>{isActive ? 'Tournament Mode' : shown.tournamentLog ? 'Part Tournament' : 'Tournament'}</span>}
            {isActive && shown.quiet ? (
              <span className="chip">Score hidden</span>
            ) : all.holesPlayed ? (
              <>
                {realPars && !done && <span className="chip accent">{toParLabel(all.strokes, all.parPlayed)}</span>}
                {!done && <span className="chip">{all.strokes} strokes</span>}
                {!(done && all.holesPlayed === holes.length) && <span className="chip">{progressLabel(holes, shown.scores, !isActive)}</span>}
              </>
            ) : (
              <span className="chip">No scores yet</span>
            )}
          </div>
        </div>
      </header>

      {undo?.kind === 'delete' && (
        <UndoCard text="Round deleted." onUndo={() => { update(undo.putBack); offerUndo(undefined) }} />
      )}
      {undo?.kind === 'edit' && undo.id === shown.id && (
        <UndoCard
          text="Changes saved. Your stats and handicap have been worked out again."
          onUndo={() => { update((d) => undoSave(d, undo.before)); offerUndo(undefined) }}
        />
      )}

      <div className={isActive && course ? 'two-col' : 'one-col'}>
      {isActive && course && <CurrentHole round={shown} course={course} />}
      <div className="col">
      {isActive && course && <GoalRows round={shown} course={course} />}
      {isActive && <TournamentRow round={shown} />}
      <TournamentStory round={shown} />

      {!isActive && shown.goal && reached?.holesLeft === 0 && <p className="footnote">Your goal was {goalName(shown.goal)}. {goalLine(reached)}</p>}

      {done && (
        <>
          <SafeBoundary message={'The picture of this round couldn\u2019t be drawn. Your scores are fine.'}>
            <RoundHero round={shown} course={course} realPars={realPars} />
          </SafeBoundary>
          {stats}
        </>
      )}

      {holes.length > 0 && (tracked.length ? (
        <div className="group">
          <button className="row-item link" onClick={() => setReplay(true)}>
            <span className="stack">
              <span>Tracked Shots</span>
              <span className="secondary small">{tracked.length} {tracked.length === 1 ? 'shot' : 'shots'} on {new Set(tracked.map((x) => x.hole)).size} of {holes.length} holes, in a list and on the map</span>
            </span>
            <ChevronRight size={16} />
          </button>
          {done && share}
        </div>
      ) : done && (
        <>
        <div className="group">{share}</div>
        <p className="footnote">No shots were tracked in this round. When you use At My Ball, Tracked Shots shows them here on the map.</p>
        </>
      ))}

      {!isActive && shown.finishedAt && (
        <SafeBoundary message={'The debrief couldn\u2019t be worked out for this round. Your scores are fine.'}>
          <Debrief round={shown} course={course} />
        </SafeBoundary>
      )}

      {!isActive && <RoundLog roundId={shown.id} />}

      {!realPars && <p className="footnote warn">The pars here are stand-ins, so the marks for over and under par, greens and up and downs are only a guess. Fill in the real pars in Courses &amp; Settings and they're worked out again.</p>}
      <Card quiet={isActive && shown.quiet} round={shown} course={course} onHole={isActive ? (i) => update((d) => withRound(d, { ...shown, current: i })) : undefined} />

      {!done && stats}
      </div>
      </div>

      {!isActive && shown.finishedAt && (
        <button className="btn-tinted" onClick={() => setEditing(true)}><PencilIcon /> Edit Round</button>
      )}
      {!isActive && shown.original && (
        confirmOriginal ? (
          <div className="group confirm">
            <p>Put this round back the way it was when you finished it? Every correction since is undone.</p>
            <div className="btn-row">
              <button
                className="btn-filled"
                onClick={() => {
                  const before = draftOf(data, shown.id)
                  update((d) => restoreOriginal(d, shown.id))
                  if (before) offerUndo({ kind: 'edit', id: shown.id, before })
                  setConfirmOriginal(false)
                }}
              >Restore Original</button>
              <button className="btn-tinted" onClick={() => setConfirmOriginal(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <p className="footnote">
            Edited {new Date(shown.editedAt ?? shown.startedAt).toLocaleDateString()}. The round as you finished it is kept.{' '}
            <button type="button" className="inline-link" onClick={() => setConfirmOriginal(true)}>Restore original</button>
          </p>
        )
      )}

      {isActive &&
        (confirmFinish ? (
          <div className="group confirm">
            <BlankHoles round={shown} holes={holes} />
            <p>Finish this round? You can still correct it later with Edit Round.</p>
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
            <p>Delete this round? Its Caddy Log notes go with it. Shots you logged still count for your clubs.</p>
            <div className="btn-row">
              <button
                className="btn-destructive"
                onClick={() => {
                  const notes = roundLog(data, shown.id)
                  const wasActive = isActive
                  update((d) => deleteRound(d, shown.id))
                  offerUndo({
                    kind: 'delete',
                    putBack: (d) =>
                      d.rounds.some((r) => r.id === shown.id)
                        ? d
                        : { ...d, rounds: [wasActive ? afterGap(shown, underWay(data, shown)) : shown, ...d.rounds], log: [...d.log, ...notes], activeRoundId: d.activeRoundId ?? (wasActive ? shown.id : undefined) },
                  })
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

/** One step that can be taken back until the next one, or until the app is closed. */
type Undo =
  | { kind: 'edit'; id: string; before: RoundDraft }
  | { kind: 'delete'; putBack: (d: AppData) => AppData }
let lastUndo: Undo | undefined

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
