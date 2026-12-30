import { withPutter } from '../domain/bag'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { LIES } from '../domain/lie'
import { measureShot } from '../domain/learning'
import { roundHoles, toParLabel, totals } from '../domain/scoring'
import type { HoleScore, Round, Shot } from '../domain/types'
import type { AppData } from '../state/data'
import { removeShot, setShotClub, setShotLie, setShotUse, SHOT_USES, shotUse } from '../state/game'
import { withRound } from '../state/helpers'
import { changeDraft, draftChanged, draftOf, lastHoleUsed, layoutChoices, saveDraft, setLayout } from '../state/roundEdit'
import type { RoundDraft } from '../state/roundEdit'
import { useStore } from '../state/store'
import { Card } from './CardGrid'
import { unitShort } from './format'
import { GroupScores } from './GroupScores'
import { ChevronLeft, ChevronRight } from './icons'
import { ScoreEntry } from './ScoreEntry'

/** The button that opens this is far down a long page, so start at the top. */
export function scrollToTop() {
  // On the unfolded screen a page can open in its own pane beside the list.
  const el = document.querySelector('.pane') ?? document.querySelector('.app main')
  el?.scrollTo(0, 0)
}

/** The correction in progress, kept while the app is open so a look at another tab doesn't lose it. */
let kept: { draft: RoundDraft; hole: number } | undefined
export const keptDraftId = () => kept?.draft.round.id

/** Corrects a finished round. Nothing changes until Save Changes, and that can be undone. */
export function RoundEditor({ round, onDone }: { round: Round; onDone: (before?: RoundDraft) => void }) {
  const { data, update } = useStore()
  const [draft, setDraftState] = useState<RoundDraft>(() => (kept?.draft.round.id === round.id ? kept.draft : draftOf(data, round.id)!))
  const [hole, setHoleState] = useState(() => (kept?.draft.round.id === round.id ? kept.hole : 0))
  const [asking, setAsking] = useState<'save' | 'discard' | undefined>()

  useEffect(() => { scrollToTop() }, [])

  const setDraft = (d: RoundDraft) => {
    kept = { draft: d, hole }
    setDraftState(d)
    setAsking(undefined)
  }
  const setHole = (i: number) => {
    kept = { draft, hole: i }
    setHoleState(i)
  }
  const change = (fn: (d: AppData) => AppData) => setDraft(changeDraft(data, draft, fn))
  const finish = (before?: RoundDraft) => {
    kept = undefined
    onDone(before)
  }

  const r = draft.round
  const course = data.courses.find((c) => c.id === r.courseId)
  const holes = roundHoles(r, course)
  const idx = Math.min(hole, Math.max(0, holes.length - 1))
  const here = holes[idx]
  const changed = useMemo(() => draftChanged(data, draft), [data, draft])
  const last = lastHoleUsed(data, draft)
  const courses = data.courses.filter((c) => c.id === r.courseId || layoutChoices(c, last).length > 0)
  const layouts = course ? layoutChoices(course, last) : []

  const was = totals(roundHoles(round, data.courses.find((c) => c.id === round.courseId)), round.scores)
  const now = totals(holes, r.scores)
  const score = (t: typeof now) => (t.strokes ? `${t.strokes} (${toParLabel(t.strokes, t.parPlayed)})` : 'no scores')

  const setScore = (s: HoleScore) =>
    change((d) => {
      const scores = r.scores.slice()
      while (scores.length < idx) scores.push({})
      scores[idx] = s
      return withRound(d, { ...r, scores })
    })
  const pickCourse = (id: string) => {
    const c = data.courses.find((x) => x.id === id)
    if (!c || c.id === r.courseId) return
    const choices = layoutChoices(c, last)
    // Stay on the same number of holes when the course has them.
    const pick = choices.find((x) => x.v.split(',').length === r.nineOrder.length) ?? choices[0]
    if (pick) setDraft(setLayout(draft, c, pick.v.split(',').map(Number), c.tees.includes(r.tee) ? r.tee : (c.tees[0] ?? '')))
  }

  return (
    <div className="page editor">
      <header className="page-head">
        <div className="nav-row">
          <button className="text-btn" onClick={() => { if (!changed) finish(); else { setAsking('discard'); scrollToTop() } }}><ChevronLeft size={22} /> Cancel</button>
        </div>
        <div className="stack">
          <h1 className="large-title">Edit Round</h1>
          <span className="secondary">{r.courseName}, {new Date(r.startedAt).toLocaleDateString()}</span>
        </div>
      </header>

      {asking === 'discard' && (
        <div className="group confirm" role="alert">
          <p>Leave without saving? The round stays as it was.</p>
          <div className="btn-row">
            <button className="btn-destructive" onClick={() => finish()}>Discard Changes</button>
            <button className="btn-tinted" onClick={() => setAsking(undefined)}>Keep Editing</button>
          </div>
        </div>
      )}

      <div className="editor-cols">
        <div className="editor-main">
          {here && (
            <div className="card">
              <div className="card-head">
                <button className="round-btn" disabled={idx === 0} onClick={() => setHole(idx - 1)} aria-label="Previous hole"><ChevronLeft /></button>
                <div className="stack center">
                  <span className="card-title">Hole {idx + 1}</span>
                  <span className="secondary small">Par {here.par}</span>
                </div>
                <button className="round-btn" disabled={idx === holes.length - 1} onClick={() => setHole(idx + 1)} aria-label="Next hole"><ChevronRight /></button>
              </div>
              <ScoreEntry key={idx} hole={here} score={r.scores[idx] ?? {}} onChange={setScore} />
              <GroupScores round={r} idx={idx} hole={here} holes={holes} change={change} />
            </div>
          )}
          <HoleShots shots={draft.shots.filter((s) => s.hole === idx + 1)} change={change} />
        </div>

        <div className="editor-side">
          <Card round={{ ...r, current: idx }} course={course} onHole={setHole} />
          <div className="group">
            <label className="row-item">
              <span>Course</span>
              <select value={course ? r.courseId : ''} onChange={(e) => pickCourse(e.target.value)}>
                {!course && <option value="" disabled>{r.courseName || 'Choose a course'}</option>}
                {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            {course && (
              <>
                <label className="row-item">
                  <span>{r.nineOrder.length > 1 ? 'Nines' : 'Nine'}</span>
                  <select value={r.nineOrder.join(',')} onChange={(e) => setDraft(setLayout(draft, course, e.target.value.split(',').map(Number), r.tee))}>
                    {!layouts.some((l) => l.v === r.nineOrder.join(',')) && <option value={r.nineOrder.join(',')}>As played</option>}
                    {layouts.map((l) => <option key={l.v} value={l.v}>{l.label}{l.group === 9 && r.nineOrder.length > 1 ? ' (9 holes)' : ''}</option>)}
                  </select>
                </label>
                <label className="row-item">
                  <span>Tees</span>
                  <select value={r.tee} onChange={(e) => setDraft(setLayout(draft, course, r.nineOrder, e.target.value))}>
                    {!course.tees.includes(r.tee) && <option value={r.tee}>{r.tee || 'Not set'}</option>}
                    {course.tees.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </label>
              </>
            )}
          </div>
          <p className="footnote">Scores stay with the hole you played them on: your 1st hole stays your 1st.</p>
        </div>
      </div>

      {asking === 'save' ? (
        <div className="group confirm editor-save" role="alert">
          <p>
            {score(was) === score(now) ? `Save these changes? The score stays ${score(now)}.` : `Save these changes? The score goes from ${score(was)} to ${score(now)}.`}{' '}
            Your stats and handicap are worked out again. You can undo this.
          </p>
          <div className="btn-row">
            <button
              className="btn-filled"
              onClick={() => {
                const before = draftOf(data, round.id)
                update((d) => saveDraft(d, draft))
                finish(before)
              }}
            >Save Changes</button>
            <button className="btn-tinted" onClick={() => setAsking(undefined)}>Keep Editing</button>
          </div>
        </div>
      ) : changed && (
        <button className="btn-filled editor-save" onClick={() => setAsking('save')}>Save Changes…</button>
      )}
    </div>
  )
}

/** The shots logged by GPS on one hole: fix the club, leave one out of your distances, or delete it. */
function HoleShots({ shots, change }: { shots: Shot[]; change: (fn: (d: AppData) => AppData) => void }) {
  const { data } = useStore()
  if (!shots.length) return null
  const units = data.settings.units
  const list = shots.slice().sort((a, b) => a.at - b.at)
  return (
    <>
      <h2 className="group-label">Logged Shots</h2>
      <div className="group">
        {list.map((s, i) => {
          const m = measureShot(s)
          const far = m ? `${Math.round(units === 'yards' ? m.yards : m.yards * 0.9144)} ${unitShort(units)}` : 'Not marked'
          return (
            <div key={s.id} className="shot-edit">
              <ShotFields s={s} n={i + 1} title={<span className="stack"><span>Shot {i + 1}</span><span className="secondary small">{far}</span></span>} change={change} onDelete={() => change((d) => removeShot(d, s.id))} />
            </div>
          )
        })}
      </div>
      <p className="footnote">Only clean strikes set your club distances. Mishits count toward how reliable the club is, and part swings toward neither.</p>
    </>
  )
}

/** What you can put right about one shot: its club, lie and kind, or delete it. */
export function ShotFields({ s, n, title, change, onDelete }: { s: Shot; n: number; title: ReactNode; change: (fn: (d: AppData) => AppData) => void; onDelete: () => void }) {
  const { data } = useStore()
  const clubs = withPutter(data.bag)
  const club = clubs.find((c) => c.id === s.clubId) ?? clubs.find((c) => c.name === s.clubName)
  return (
    <>
      <label className="row-item">
        {title}
        <select
          aria-label={`Club for shot ${n}`}
          value={club?.id ?? ''}
          onChange={(e) => {
            const c = clubs.find((x) => x.id === e.target.value)
            if (c) change((d) => setShotClub(d, s.id, c, true))
          }}
        >
          {!club && <option value="" disabled>{s.clubName}</option>}
          {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label className="row-item">
        <span>Lie</span>
        <select aria-label={`Lie for shot ${n}`} value={s.lie ?? ''} onChange={(e) => change((d) => setShotLie(d, s.id, (e.target.value || undefined) as Shot['lie'], s.stance))}>
          <option value="">Not Set</option>
          {LIES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select>
      </label>
      <div className="shot-edit-row">
        <div className="segmented" role="group" aria-label={`Shot ${n} in your distances`}>
          {SHOT_USES.map(([use, name]) => (
            <button key={use} type="button" aria-pressed={shotUse(s) === use} onClick={() => change((d) => setShotUse(d, s.id, use))}>{name}</button>
          ))}
        </div>
        <button type="button" className="text-btn shot-delete" aria-label={`Delete shot ${n}`} onClick={onDelete}>Delete</button>
      </div>
    </>
  )
}
