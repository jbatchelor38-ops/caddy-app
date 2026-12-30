import { useMemo, useState } from 'react'
import { roundHoles, toParLabel, totals } from '../domain/scoring'
import { roundShape } from '../domain/roundShape'
import type { Course, PastRound, Round } from '../domain/types'
import { parsAreReal } from '../state/courseLibrary'
import { asRound, everyHole, keptTwice, pastPutts, toFillIn, totalOnly } from '../state/imported'
import { roundShots } from '../state/plan'
import { pastToPar } from '../state/stats'
import { useStore } from '../state/store'
import { signedPar as toPar } from './format'
import { ChevronDown, ChevronRight } from './icons'
import { RoundShape } from './RoundShape'

/** One line in the history: a round played in the app, or one imported from 18Birdies. */
type Entry =
  | { kind: 'app'; id: string; at: number; round: Round }
  | { kind: 'past'; id: string; at: number; past: PastRound }

/** How many rounds the quick look at the top shows. */
const RECENT = 3

/** "34 putts · 7/14 fairways · 5/18 greens", with only what was really kept. */
function quickStats(e: Entry, courseOf: (r: Round) => Course | undefined, shots: number): string {
  const bits: (string | false | undefined)[] = []
  if (e.kind === 'past') {
    const putts = pastPutts(e.past)
    const { fairways: f, greens: g } = e.past
    bits.push(putts !== undefined && `${putts} putts`, f && f.tracked > 0 && `${f.hit}/${f.tracked} fairways`, g && g.tracked > 0 && `${g.hit}/${g.tracked} greens`)
  } else {
    const c = courseOf(e.round)
    const t = totals(roundHoles(e.round, c), e.round.scores)
    const played = e.round.scores.filter((s) => s.strokes !== undefined)
    // Putts on half the holes would read as a great day on the greens.
    const all = played.length > 0 && played.every((s) => s.putts !== undefined)
    bits.push(all && `${t.putts} putts`, t.fairwayChances > 0 && `${t.fairwaysHit}/${t.fairwayChances} fairways`, t.girChances > 0 && parsAreReal(e.round, c) && `${t.greensInReg}/${t.girChances} greens`, shots > 0 && `${shots} tracked ${shots === 1 ? 'shot' : 'shots'}`)
  }
  return bits.filter(Boolean).join(' · ')
}

/** Which years are open, kept while the app is open so a look at a round doesn't fold them. */
let openYears: Set<number> | undefined

/**
 * A quick look at the last few rounds, then every finished round, newest
 * first and grouped by year: the ones played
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
        return p.holeStrokes.length === 18 && everyHole(p) && p.strokes ? [p.strokes] : []
      }
      const r = e.round
      const t = totals(roundHoles(r, courseOf(r)), r.scores)
      return r.scores.length === 18 && t.holesPlayed === 18 ? [t.strokes] : []
    })
    return scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined
  }

  const row = (e: Entry, look?: boolean) => {
    const card = !look ? undefined : e.kind === 'app' ? e.round : asRound(data, e.past)
    const real = card && parsAreReal(card, courseOf(card)) ? card : undefined
    // A picture of the round when its pars are known; the numbers when they aren't.
    const strip = real && real.scores.some((x) => x.strokes) && <RoundShape small shape={roundShape(roundHoles(real, courseOf(real)), real.scores)} />
    const line = look && !strip ? quickStats(e, courseOf, e.kind === 'app' ? roundShots(data, e.id).length : 0) : undefined
    const stats = strip || line && <span className="secondary small">{line}</span>
    if (e.kind === 'app') {
      const r = e.round
      const c = courseOf(r)
      const t = totals(roundHoles(r, c), r.scores)
      return (
        <button key={e.id} className="row-item link" onClick={() => onOpenApp(r.id)}>
          <span className="stack">
            <span>{r.courseName}</span>
            <span className="secondary small">
              {date(r.startedAt)} · {t.holesPlayed && t.holesPlayed < r.scores.length ? `${t.holesPlayed} of ${r.scores.length} holes` : r.nineOrder.map((n) => c?.nines[n]?.name).join(' / ')}
            </span>
            {stats}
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
            {date(p.at)} · {totalOnly(p) ? `${p.holeStrokes.length} holes, total only` : played < p.holeStrokes.length ? `${played} of ${p.holeStrokes.length} holes` : nines ?? `${p.holeStrokes.length} holes`} · {p.source === 'file' ? 'Imported' : '18Birdies'}
          </span>
          {stats}
        </span>
        <span className="history-score">
          <b>{p.strokes || '–'}</b>
          {over !== undefined ? <span className="secondary small">{toPar(over)}</span> : null}
        </span>
        <ChevronRight size={16} />
      </button>
    )
  }
  // A round kept in the app and imported too is one round here.
  const twice = useMemo(() => keptTwice(data), [data])
  const recent = entries.filter((e) => !twice.has(e.id)).slice(0, RECENT)

  return (
    <>
      {recent.length > 0 && (
        <>
          <h2 className="group-label">Recent Rounds</h2>
          <div className="group recent-rounds">{recent.map((e) => row(e, true))}</div>
        </>
      )}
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
        <p className="footnote">No finished rounds yet. Rounds you import in Courses &amp; Settings show up here too.</p>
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
              {isOpen && list.map((e) => row(e))}
            </div>
          </div>
          )
        })
      )}
    </>
  )
}
