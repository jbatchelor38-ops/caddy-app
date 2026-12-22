import { useMemo, useState } from 'react'
import { roundHoles, toParLabel, totals } from '../domain/scoring'
import type { Course, PastRound, Round } from '../domain/types'
import { parsAreReal } from '../state/courseLibrary'
import { asRound, toFillIn } from '../state/imported'
import { pastToPar } from '../state/stats'
import { useStore } from '../state/store'
import { signedPar as toPar } from './format'
import { ChevronDown, ChevronRight } from './icons'

/** One line in the history: a round played in the app, or one imported from 18Birdies. */
type Entry =
  | { kind: 'app'; id: string; at: number; round: Round }
  | { kind: 'past'; id: string; at: number; past: PastRound }

/** Which years are open, kept while the app is open so a look at a round doesn't fold them. */
let openYears: Set<number> | undefined

/**
 * Every finished round, newest first and grouped by year: the ones played
 * in the app and the ones imported from 18Birdies, side by side. Each year
 * folds into one row that opens its rounds, so years of imported rounds
 * aren't one long list.
 */
export function RoundHistory({ onOpenApp, onOpenPast, onFillIn }: { onOpenApp: (id: string) => void; onOpenPast: (id: string) => void; onFillIn: () => void }) {
  const { data } = useStore()
  const courseOf = (r: Round): Course | undefined => data.courses.find((c) => c.id === r.courseId)
  const entries: Entry[] = [
    ...data.rounds.filter((r) => r.finishedAt).map((r): Entry => ({ kind: 'app', id: r.id, at: r.startedAt, round: r })),
    ...data.history.map((p): Entry => ({ kind: 'past', id: p.id, at: p.at, past: p })),
  ].sort((a, b) => b.at - a.at)

  const missing = useMemo(() => toFillIn(data).length, [data])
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
      {missing > 0 && (
        <div className="group">
          <button className="row-item link" onClick={onFillIn}>
            <span className="stack">
              <span>Add Details to Imported Rounds</span>
              <span className="secondary small">{missing} {missing === 1 ? 'round has' : 'rounds have'} no nines or tees yet</span>
            </span>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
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
                const known = asRound(data, p)
                const nines = known?.nineOrder.map((n) => courseOf(known)?.nines[n]?.name).join(' / ')
                const over = pastToPar(data, p)
                return (
                  <button key={e.id} className="row-item link" onClick={() => onOpenPast(p.id)}>
                    <span className="stack">
                      <span>{known?.courseName ?? p.courseName}</span>
                      <span className="secondary small">
                        {date(p.at)} · {played < p.holeStrokes.length ? `${played} of ${p.holeStrokes.length} holes` : nines ?? `${p.holeStrokes.length} holes`} · 18Birdies
                      </span>
                    </span>
                    <span className="history-score">
                      <b>{p.strokes || '–'}</b>
                      {over !== undefined ? <span className="secondary small">{toPar(over)}</span> : null}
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
