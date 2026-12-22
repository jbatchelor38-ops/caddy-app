import { useState } from 'react'
import { roundHoles, toParLabel, totals } from '../domain/scoring'
import type { Course, PastRound, Round } from '../domain/types'
import { parsAreReal } from '../state/courseLibrary'
import { useStore } from '../state/store'
import { ChevronDown, ChevronLeft, ChevronRight } from './icons'

/** One line in the history: a round played in the app, or one imported from 18Birdies. */
type Entry =
  | { kind: 'app'; id: string; at: number; round: Round }
  | { kind: 'past'; id: string; at: number; past: PastRound }

const toPar = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `\u2212${-n}`)

/** Which years are open, kept while the app is open so a look at a round doesn't fold them. */
let openYears: Set<number> | undefined

/**
 * Every finished round, newest first and grouped by year: the ones played
 * in the app and the ones imported from 18Birdies, side by side. Each year
 * folds into one row that opens its rounds, so years of imported rounds
 * aren't one long list.
 */
export function RoundHistory({ onOpenApp, onOpenPast }: { onOpenApp: (id: string) => void; onOpenPast: (id: string) => void }) {
  const { data } = useStore()
  const courseOf = (r: Round): Course | undefined => data.courses.find((c) => c.id === r.courseId)
  const entries: Entry[] = [
    ...data.rounds.filter((r) => r.finishedAt).map((r): Entry => ({ kind: 'app', id: r.id, at: r.startedAt, round: r })),
    ...data.history.map((p): Entry => ({ kind: 'past', id: p.id, at: p.at, past: p })),
  ].sort((a, b) => b.at - a.at)

  const years = new Map<number, Entry[]>()
  for (const e of entries) {
    const y = new Date(e.at).getFullYear()
    years.set(y, [...(years.get(y) ?? []), e])
  }
  const date = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const [open, setOpen] = useState<Set<number>>(() => openYears ?? new Set())
  const toggle = (y: number) =>
    setOpen((o) => {
      const n = new Set(o)
      if (n.has(y)) n.delete(y)
      else n.add(y)
      return (openYears = n)
    })
  // The year's average for full 18-hole rounds, the way most golfers count.
  const average = (list: Entry[]) => {
    const scores = list.flatMap((e) => {
      if (e.kind === 'past') {
        const p = e.past
        return p.holeStrokes.length === 18 && p.holeStrokes.every((h) => h !== null) && p.strokes ? [p.strokes] : []
      }
      const r = e.round
      const t = totals(roundHoles(r, courseOf(r)), r.scores)
      return r.scores.length === 18 && t.holesPlayed === 18 ? [t.strokes] : []
    })
    return scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined
  }

  return (
    <>
      <span className="group-label">Past Rounds{entries.length ? ` · ${entries.length}` : ''}</span>
      {entries.length === 0 ? (
        <p className="footnote">No finished rounds yet. Rounds you import from 18Birdies in Courses &amp; Settings show up here too.</p>
      ) : (
        [...years].map(([year, list]) => {
          const isOpen = open.has(year)
          const avg = average(list)
          return (
          <div key={year} className="history-year">
            <div className="group">
              <button
                className="row-item link year-row"
                aria-expanded={isOpen}
                onClick={() => toggle(year)}
              >
                <span className="year-name">{year}</span>
                <span className="secondary year-sum">
                  {list.length} {list.length === 1 ? 'round' : 'rounds'}{avg ? ` · avg ${avg}` : ''}
                </span>
                <ChevronDown size={16} className="disclosure" />
              </button>
              {isOpen && list.map((e) => {
                if (e.kind === 'app') {
                  const r = e.round
                  const c = courseOf(r)
                  const t = totals(roundHoles(r, c), r.scores)
                  return (
                    <button key={e.id} className="row-item link" onClick={() => onOpenApp(r.id)}>
                      <span className="stack">
                        <span>{r.courseName}</span>
                        <span className="secondary small">
                          {date(r.startedAt)} · {r.nineOrder.map((n) => c?.nines[n]?.name).join(' / ')}
                        </span>
                      </span>
                      <span className="history-score">
                        <b>{t.strokes || '–'}</b>
                        {t.holesPlayed && parsAreReal(r, c) ? <span className="secondary small">{toParLabel(t.strokes, t.parPlayed)}</span> : null}
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  )
                }
                const p = e.past
                const played = p.holeStrokes.filter((h) => h !== null).length
                return (
                  <button key={e.id} className="row-item link" onClick={() => onOpenPast(p.id)}>
                    <span className="stack">
                      <span>{p.courseName}</span>
                      <span className="secondary small">
                        {date(p.at)} · {played < p.holeStrokes.length ? `${played} of ${p.holeStrokes.length}` : p.holeStrokes.length} holes · 18Birdies
                      </span>
                    </span>
                    <span className="history-score">
                      <b>{p.strokes || '–'}</b>
                      {p.toPar !== undefined ? <span className="secondary small">{toPar(p.toPar)}</span> : null}
                    </span>
                    <ChevronRight size={16} />
                  </button>
                )
              })}
            </div>
          </div>
          )
        })
      )}
    </>
  )
}

/** The hole-by-hole card for a round imported from 18Birdies. */
export function PastRoundCard({ past, onBack }: { past: PastRound; onBack: () => void }) {
  const { update } = useStore()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const n = past.holeStrokes.length
  const halves = n > 9 ? [[0, 9], [9, n]] : [[0, n]]
  const sum = (a: number, b: number) => past.holeStrokes.slice(a, b).reduce<number>((s, h) => s + (h ?? 0), 0)
  const played = past.holeStrokes.filter((h) => h !== null).length
  const frac = (m: PastRound['fairways']) => (m && m.tracked ? `${m.hit}/${m.tracked}` : '–')

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Back</button></div>
        <div className="title-row">
          <div className="stack">
            <h1 className="large-title">Scorecard</h1>
            <span className="secondary">
              {past.courseName}, {new Date(past.at).toLocaleDateString()}
            </span>
          </div>
          <div className="stack end">
            <span className="to-par">{past.toPar !== undefined ? toPar(past.toPar) : past.strokes}</span>
            <span className="secondary small">{played < n ? `${played} of ${n} holes` : `${n} holes`}</span>
          </div>
        </div>
      </header>

      {halves.map(([a, b], hi) => (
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
      ))}

      <div className="group stats four">
        <div><span>Total</span><b>{past.strokes || '–'}</b></div>
        <div><span>Putts</span><b>{past.putts ?? '–'}</b></div>
        <div><span>Fairways</span><b>{frac(past.fairways)}</b></div>
        <div><span>Greens</span><b>{frac(past.greens)}</b></div>
      </div>
      <p className="footnote">
        Imported from 18Birdies, which saved the strokes on each hole but not which nines or tees you played, so
        there are no pars or putts per hole. Putts, fairways and greens are round totals where you entered them.
        {past.handicap !== undefined ? ` 18Birdies scored this round ${past.handicap.toFixed(1)} for your handicap.` : ''}
      </p>

      <div className="group spaced">
        {confirmDelete ? (
          <div className="confirm">
            <p>Delete this imported round for good? Importing the same 18Birdies file again brings it back.</p>
            <div className="btn-row">
              <button
                className="btn-destructive"
                onClick={() => {
                  update((d) => ({ ...d, history: d.history.filter((h) => h.id !== past.id) }))
                  onBack()
                }}
              >Delete</button>
              <button className="btn-tinted" onClick={() => setConfirmDelete(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button className="row-item destructive" onClick={() => setConfirmDelete(true)}>Delete Round</button>
        )}
      </div>
    </div>
  )
}
