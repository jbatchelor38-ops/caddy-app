import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { Course, PastRound } from '../domain/types'
import type { AppData } from '../state/data'
import { detailsBack, giveTees, layoutsFor, sameTeesToo, setDetails, startDetails, theirPar, toFillIn, usualLayout } from '../state/imported'
import type { DetailsDraft } from '../state/imported'
import { useStore } from '../state/store'
import { ChevronLeft } from './icons'
import { scrollToTop } from './RoundEditor'
import { UndoCard } from './UndoCard'

type Undo = { text: string; back: (d: AppData) => AppData }

/** Just the strokes, for a round whose pars aren't known. */
export function StrokesCard({ past }: { past: PastRound }) {
  const n = past.holeStrokes.length
  const halves = n > 9 ? [[0, 9], [9, n]] : [[0, n]]
  const sum = (a: number, b: number) => past.holeStrokes.slice(a, b).reduce<number>((s, h) => s + (h ?? 0), 0)
  return halves.map(([a, b], hi) => (
    <div key={a} className="group table-wrap">
      <table className="sc across card-grid">
        <caption>{n > 9 ? (hi ? 'Back nine' : 'Front nine') : 'Nine holes'}</caption>
        <tbody>
          <tr className="head">
            <th scope="row">Hole</th>
            {past.holeStrokes.slice(a, b).map((_, i) => <th key={i} scope="col">{a + i + 1}</th>)}
            <th scope="col">{n > 9 ? (hi ? 'In' : 'Out') : 'Tot'}</th>
          </tr>
          <tr>
            <th scope="row">Score</th>
            {past.holeStrokes.slice(a, b).map((h, i) => <td key={i}>{h ?? '–'}</td>)}
            <td><b>{sum(a, b) || '–'}</b></td>
          </tr>
        </tbody>
      </table>
    </div>
  ))
}

const parOf = (c: Course, order: number[]) => order.reduce((a, n) => a + (c.nines[n]?.holes.reduce((b, h) => b + h.par, 0) ?? 0), 0)

/** Course, nines, tees and missing putts for one imported round. */
function DetailsForm({ past, draft, setDraft }: { past: PastRound; draft: DetailsDraft; setDraft: (d: DetailsDraft) => void }) {
  const { data } = useStore()
  const course = data.courses.find((c) => c.id === draft.courseId)
  const courses = data.courses.filter((c) => layoutsFor(c, past).length).sort((a, b) => a.name.localeCompare(b.name))
  const layouts = course ? layoutsFor(course, past) : []
  const theirs = theirPar(past)
  const par = course && !course.parsUnchecked && draft.nineOrder ? parOf(course, draft.nineOrder) : undefined
  const pickCourse = (id: string) => {
    const c = data.courses.find((x) => x.id === id)
    if (c) setDraft({ courseId: id, nineOrder: usualLayout(c, past), tee: c.tees.length === 1 ? c.tees[0] : undefined, putts: draft.putts })
  }
  return (
    <>
      <div className="group">
        <label className="row-item">
          <span>Course</span>
          <select value={course ? draft.courseId : ''} onChange={(e) => pickCourse(e.target.value)}>
            {!course && <option value="" disabled>Choose</option>}
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {course && (
          <>
            <label className="row-item">
              <span>{past.holeStrokes.length > 9 ? 'Nines' : 'Nine'}</span>
              <select value={draft.nineOrder?.join(',') ?? ''} onChange={(e) => setDraft({ ...draft, nineOrder: e.target.value.split(',').map(Number) })}>
                {!draft.nineOrder && <option value="" disabled>Choose</option>}
                {layouts.map((l) => <option key={l.v} value={l.v}>{l.label}</option>)}
              </select>
            </label>
            <label className="row-item">
              <span>Tees</span>
              <select value={draft.tee ?? ''} onChange={(e) => setDraft({ ...draft, tee: e.target.value })}>
                {!draft.tee && <option value="" disabled>Choose</option>}
                {draft.tee && !course.tees.includes(draft.tee) && <option value={draft.tee}>{draft.tee}</option>}
                {course.tees.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
          </>
        )}
        {past.putts === undefined && (
          <label className="row-item">
            <span>Total putts</span>
            <input
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="Optional"
              value={draft.putts ?? ''}
              onChange={(e) => {
                const v = Number(e.target.value.replace(/\D/g, '').slice(0, 3))
                setDraft({ ...draft, putts: v > 0 && v <= 150 ? v : undefined })
              }}
            />
          </label>
        )}
      </div>
      {theirs !== undefined && par !== undefined && theirs !== par && (
        <p className="footnote" role="status">
          {past.source === 'file' ? 'Your file' : '18Birdies'} had this round at par {theirs}, and these nines add up to {par}. Check the nines, or the pars on the course page.
        </p>
      )}
    </>
  )
}

const ready = (d: DetailsDraft) => Boolean(d.courseId && d.nineOrder && d.tee)

/** Asks once before giving the same tees to every other round at a course. */
function SameTees({ draft, past, onApply }: { draft: DetailsDraft; past: PastRound; onApply: (n: number) => void }) {
  const { data } = useStore()
  const [asking, setAsking] = useState(false)
  const course = data.courses.find((c) => c.id === draft.courseId)
  const others = course && ready(draft) ? sameTeesToo(data, course.id).filter((h) => h.id !== past.id) : []
  if (!course || !others.length) return null
  const all = others.length + 1
  return asking ? (
    <div className="group confirm" role="alert">
      <p>Save {all} rounds at {course.name} as played from the {draft.tee} tees? The other {others.length} are saved in the usual order, front nine first. You can undo this, or change any of them later.</p>
      <div className="btn-row">
        <button className="btn-filled" onClick={() => onApply(all)}>Save {all} Rounds</button>
        <button className="btn-tinted" onClick={() => setAsking(false)}>Cancel</button>
      </div>
    </div>
  ) : (
    <button className="btn-tinted" onClick={() => setAsking(true)}>Use {draft.tee} Tees for All {all} Rounds Here…</button>
  )
}

function Frame({ past, back, onBack, title, children }: { past?: PastRound; back: string; onBack: () => void; title: string; children: ReactNode }) {
  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> {back}</button></div>
        <div className="stack">
          <h1 className="large-title">{title}</h1>
          {past && <span className="secondary">{past.courseName}, {new Date(past.at).toLocaleDateString()} · {past.strokes} strokes</span>}
        </div>
      </header>
      {children}
    </div>
  )
}

/** Saves this round's details and gives its tees to the others at the course. */
const saveAll = (d: AppData, past: PastRound, draft: DetailsDraft) => giveTees(setDetails(d, past.id, draft), draft.courseId!, draft.tee!)
const bulkIds = (d: AppData, past: PastRound, draft: DetailsDraft) => [past.id, ...sameTeesToo(d, draft.courseId!).map((h) => h.id)]

/** Details for one round, opened from its scorecard. */
export function DetailsEditor({ past, onDone }: { past: PastRound; onDone: (undo?: Undo) => void }) {
  const { data, update } = useStore()
  const [draft, setDraft] = useState<DetailsDraft>(() => startDetails(data, past))
  useEffect(() => { scrollToTop() }, [])
  const one = detailsBack(data, [past.id])
  return (
    <Frame past={past} back="Cancel" onBack={() => onDone()} title="Round Details">
      <StrokesCard past={past} />
      <DetailsForm past={past} draft={draft} setDraft={setDraft} />
      <button
        className="btn-filled"
        disabled={!ready(draft)}
        onClick={() => { update((d) => setDetails(d, past.id, draft)); onDone({ text: 'Details saved.', back: one }) }}
      >Save Details</button>
      <SameTees
        draft={draft}
        past={past}
        onApply={(n) => {
          const back = detailsBack(data, bulkIds(data, past, draft))
          update((d) => saveAll(d, past, draft))
          onDone({ text: `Details saved for ${n} rounds.`, back })
        }}
      />
      {past.details && (
        <div className="group spaced">
          <button className="row-item destructive" onClick={() => { update((d) => setDetails(d, past.id, undefined)); onDone({ text: 'Details removed.', back: one }) }}>Remove Details</button>
        </div>
      )}
    </Frame>
  )
}

/** Goes through the imported rounds with no details, one at a time. */
export function FillInDetails({ onBack }: { onBack: () => void }) {
  const { data } = useStore()
  const [skipped, setSkipped] = useState<string[]>([])
  const [undo, setUndo] = useState<Undo>()
  const { update } = useStore()
  const left = toFillIn(data)
  const past = left.find((h) => !skipped.includes(h.id))
  const id = past?.id
  useEffect(() => { scrollToTop() }, [id])
  const undoCard = undo && <UndoCard text={undo.text} onUndo={() => { update(undo.back); setUndo(undefined) }} />
  if (!past) {
    return (
      <Frame back="Scorecard" onBack={onBack} title="Round Details">
        {undoCard}
        <p>{left.length ? `That's all of them for now. ${left.length} skipped ${left.length === 1 ? 'round is' : 'rounds are'} still without details.` : 'Every imported round has its details.'}</p>
        {left.length > 0 && <button className="btn-tinted" onClick={() => setSkipped([])}>Go Through Skipped Rounds</button>}
      </Frame>
    )
  }
  return (
    <Frame past={past} back="Scorecard" onBack={onBack} title="Round Details">
      {undoCard}
      <FillInOne
        key={past.id}
        past={past}
        left={left.length - skipped.filter((s) => left.some((h) => h.id === s)).length}
        onSaved={setUndo}
        onSkip={() => { setUndo(undefined); setSkipped([...skipped, past.id]) }}
      />
    </Frame>
  )
}

function FillInOne({ past, left, onSaved, onSkip }: { past: PastRound; left: number; onSaved: (u: Undo) => void; onSkip: () => void }) {
  const { data, update } = useStore()
  const [draft, setDraft] = useState<DetailsDraft>(() => startDetails(data, past))
  return (
    <>
      <StrokesCard past={past} />
      <DetailsForm past={past} draft={draft} setDraft={setDraft} />
      <div className="btn-row">
        <button
          className="btn-filled"
          disabled={!ready(draft)}
          onClick={() => {
            const back = detailsBack(data, [past.id])
            update((d) => setDetails(d, past.id, draft))
            onSaved({ text: `${new Date(past.at).toLocaleDateString()} saved.`, back })
          }}
        >Save &amp; Next</button>
        <button className="btn-tinted" onClick={onSkip}>Skip</button>
      </div>
      <SameTees
        draft={draft}
        past={past}
        onApply={(n) => {
          const back = detailsBack(data, bulkIds(data, past, draft))
          update((d) => saveAll(d, past, draft))
          onSaved({ text: `Details saved for ${n} rounds.`, back })
        }}
      />
      <p className="footnote">{left} {left === 1 ? 'round' : 'rounds'} to go. Skip any you don&rsquo;t remember: a skipped round still counts in your totals.</p>
    </>
  )
}
