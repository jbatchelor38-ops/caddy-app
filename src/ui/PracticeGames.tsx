import { useMemo, useState } from 'react'
import type { PracticeArea } from '../domain/practice'
import { AREA_NAMES, gameRecord, GAMES, gamesFor, MAX_SCORES_PER_GAME, scoreMessage } from '../domain/practiceGames'
import type { PracticeGame, PracticeScore } from '../domain/practiceGames'
import { practiceHistory, weekStart } from '../domain/practiceWeek'
import { challengeFor, planAtWeekStart, practiceResults } from '../state/practice'
import { useStore } from '../state/store'
import { useNow } from './useNow'
import { ChevronRight } from './icons'

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

/** Practice games with a score to beat, the ones for your weak spots first. */
export function PracticeGames({ focus, level }: { focus: PracticeArea[]; level?: number }) {
  const { forYou, more } = useMemo(() => gamesFor(focus), [focus])
  const [open, setOpen] = useState<string | undefined>(forYou[0]?.id)
  const [showMore, setShowMore] = useState(false)
  const toggle = (id: string) => setOpen((o) => (o === id ? undefined : id))
  return (
    <>
      <WeeklyChallenge />
      <h2 className="group-label">Practice games</h2>
      {forYou.map((g) => <GameCard key={g.id} game={g} level={level} open={open === g.id} onToggle={() => toggle(g.id)} />)}
      <button className="text-btn more-games" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
        {showMore ? 'Fewer games' : `${more.length} more games`} <ChevronRight size={14} />
      </button>
      {showMore && more.map((g) => <GameCard key={g.id} game={g} level={level} open={open === g.id} onToggle={() => toggle(g.id)} />)}
      <p className="footnote">
        Games for your weak spots come first. Before your first score, the target is about what a golfer 5 shots better than you
        gets. After that, it&rsquo;s your own best.
      </p>
      <PracticeLog />
    </>
  )
}

/** One game a week from your weakest parts, with a target that's a step past your usual. */
function WeeklyChallenge() {
  const { data, update } = useStore()
  const now = useNow()
  const week = weekStart(now)
  // The plan only changes with the week or your rounds, not with each score.
  const plan = useMemo(
    () => planAtWeekStart(data, week),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.rounds, data.history, data.shots, data.bag, data.courses, week],
  )
  const c = challengeFor(data, now, plan)
  const level = data.settings.practiceLevel
  return (
    <>
      <h2 className="group-label">This week&rsquo;s challenge</h2>
      <section className="card challenge">
        <div className="card-head">
          <span className="stack">
            <span className="game-area">{AREA_NAMES[c.game.area]}</span>
            <span className="card-title">{c.game.name}</span>
          </span>
          <span className="stack end">
            <span className="game-beat"><b>{c.target}</b>/{c.game.max}</span>
            <span className="label">{c.done ? 'Done' : 'To pass'}</span>
          </span>
        </div>
        <p className="practice-why">{c.game.setup} {c.game.scoring}</p>
        <p className="challenge-status" role="status">
          {c.done
            ? `Passed with ${c.best}. A new one starts Monday.`
            : c.tries
              ? `Best so far ${c.best}, ${c.tries} ${c.tries === 1 ? 'try' : 'tries'}. You have until Sunday night.`
              : 'Not played yet this week. You have until Sunday night.'}
        </p>
        <GameEntry game={c.game} start={c.target} level={plan.level} />
      </section>
      <div className="group">
        <label className="row-item">
          <span>Challenge target</span>
          <select
            value={level ?? 'normal'}
            onChange={(e) => {
              const v = e.target.value
              update((d) => ({ ...d, settings: { ...d.settings, practiceLevel: v === 'normal' ? undefined : (v as 'easier' | 'harder') } }))
            }}
          >
            <option value="easier">Easier</option>
            <option value="normal">Normal</option>
            <option value="harder">Harder</option>
          </select>
        </label>
      </div>
      <p className="footnote">
        {plan.focus.length ? 'Picked from the parts of your game that cost you the most. ' : ''}
        The target is {c.from === 'scores' ? 'one better than your usual score at it before this week' : 'about what a golfer 5 shots better than you gets, until you have a score'}{level ? `, made a step ${level}` : ''}.
      </p>
    </>
  )
}

const RESULTS = {
  putting: { name: 'Three-putts', say: (v: number) => `${(v * 18).toFixed(1)} a round` },
  shortGame: { name: 'Up and downs', say: (v: number) => `${Math.round(v * 100)}%` },
  approach: { name: 'Greens hit', say: (v: number) => `${Math.round(v * 100)}%` },
  offTee: { name: 'Fairways hit', say: (v: number) => `${Math.round(v * 100)}%` },
} as const
/** Practice days listed before Show All. */
const DAYS_SHOWN = 5

/** How often you practice, whether the scores are moving, and what your rounds did since. */
function PracticeLog() {
  const { data } = useStore()
  const now = useNow()
  const h = useMemo(() => practiceHistory(data.practice, now), [data.practice, now])
  const links = useMemo(() => practiceResults(data), [data])
  const [all, setAll] = useState(false)
  if (!h.days.length) return null
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  const name = (id: string) => GAMES.find((g) => g.id === id)
  const move = (a: number, b: number) => (b > a ? 'Up' : b < a ? 'Down' : 'Steady')
  return (
    <>
      <h2 className="group-label">Practice history</h2>
      <div className="tiles three">
        <div className="tile"><span>Last 4 weeks</span><b>{h.recentDays}</b><span className="tile-sub">{h.recentDays === 1 ? 'day' : 'days'}</span></div>
        <div className="tile"><span>In a row</span><b>{h.streak}</b><span className="tile-sub">{h.streak === 1 ? 'week' : 'weeks'}</span></div>
        <div className="tile"><span>All time</span><b>{h.days.length}</b><span className="tile-sub">{h.days.length === 1 ? 'day' : 'days'}</span></div>
      </div>
      {h.trends.length > 0 && (
        <div className="group">
          {h.trends.map((t) => (
            <div key={t.game.id} className="row-item">
              <span className="stack"><span>{t.game.name}</span><span className="secondary small">First 3 scores against your last 3, of {t.scores}</span></span>
              <b className="num">{t.first} to {t.last}<span className="secondary small trend-word">{move(t.first, t.last)}</span></b>
            </div>
          ))}
        </div>
      )}
      {links.length > 0 && (
        <>
          <h3 className="group-label">Your rounds since you started</h3>
          <div className="group">
            {links.map((l) => {
              const r = RESULTS[l.area as keyof typeof RESULTS]
              return (
                <div key={l.area} className="row-item">
                  <span className="stack">
                    <span>{r.name}</span>
                    <span className="secondary small">{l.before.rounds} rounds before {day(l.since)}, {l.after.rounds} since</span>
                  </span>
                  <b className="num">{r.say(l.before.value)}<span className="secondary small trend-word">now {r.say(l.after.value)}</span></b>
                </div>
              )
            })}
          </div>
          <p className="footnote">Practice may not be the only reason a number moved: courses, weather and luck count too.</p>
        </>
      )}
      <div className="group">
        {(all ? h.days : h.days.slice(0, DAYS_SHOWN)).map((d) => (
          <div key={d.at} className="row-item">
            <span className="stack">
              <span>{day(d.at)}</span>
              {d.scores.map((s) => <span key={s.id} className="secondary small">{name(s.gameId)?.name}: {s.score} of {name(s.gameId)?.max}</span>)}
            </span>
          </div>
        ))}
        {!all && h.days.length > DAYS_SHOWN && <button className="row-item link" onClick={() => setAll(true)}><span>Show All {h.days.length} Days</span></button>}
      </div>
    </>
  )
}

function GameCard({ game, level, open, onToggle }: { game: PracticeGame; level?: number; open: boolean; onToggle: () => void }) {
  const { data } = useStore()
  const rec = useMemo(() => gameRecord(game, data.practice, level), [game, data.practice, level])
  const recent = rec.scores.slice(0, 10).reverse()
  const bodyId = `game-${game.id}`

  return (
    <section className="card game-card">
      <button className="game-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span className="stack">
          <span className="game-area">{AREA_NAMES[game.area]}</span>
          <span className="card-title">{game.name}</span>
        </span>
        <span className="stack end">
          <span className="game-beat"><b>{rec.toBeat}</b>/{game.max}</span>
          <span className="label">{rec.starter ? 'Target' : 'To beat'}</span>
        </span>
      </button>
      {open && (
        <div id={bodyId} className="game-body">
          <p className="practice-why">{game.setup} {game.scoring}</p>
          {!rec.starter && (
            <div className="game-stats">
              <span>Best <b>{rec.best}</b></span>
              <span>Last <b>{rec.last}</b></span>
              <span>Last 5 <b>{rec.recent}</b></span>
              <span>Played <b>{rec.scores.length}</b></span>
            </div>
          )}
          {recent.length > 1 && (
            <div className="game-bars" role="img" aria-label={`Recent scores: ${recent.map((s) => s.score).join(', ')}`}>
              {recent.map((s) => (
                <i key={s.id} className={s.score === rec.best ? 'best' : ''} style={{ height: `${Math.max(6, (s.score / game.max) * 100)}%` }} />
              ))}
            </div>
          )}
          <GameEntry game={game} start={rec.toBeat} level={level} />
        </div>
      )}
    </section>
  )
}

/** The score stepper for one game, with what to say after a save and its Undo. */
function GameEntry({ game, start, level }: { game: PracticeGame; start: number; level?: number }) {
  const { data, update } = useStore()
  const [score, setScore] = useState<number | undefined>()
  const [msg, setMsg] = useState<{ text: string; id: string }>()

  const save = () => {
    if (score === undefined) return
    const s: PracticeScore = { id: newId(), gameId: game.id, score, at: Date.now() }
    setMsg({ text: scoreMessage(game, score, gameRecord(game, data.practice, level)), id: s.id })
    update((d) => {
      // Keep the newest scores for each game.
      const mine = d.practice.filter((p) => p.gameId === game.id).sort((a, b) => b.at - a.at)
      const drop = new Set(mine.slice(MAX_SCORES_PER_GAME - 1).map((p) => p.id))
      return { ...d, practice: [...d.practice.filter((p) => !drop.has(p.id)), s] }
    })
    setScore(undefined)
  }
  const undo = () => {
    if (!msg) return
    const id = msg.id
    update((d) => ({ ...d, practice: d.practice.filter((p) => p.id !== id) }))
    setMsg(undefined)
  }
  return (
    <>
      <div className="game-entry">
        <button type="button" className="round-btn" aria-label="One less" onClick={() => setScore((v) => Math.max(0, (v ?? start) - 1))}>−</button>
        <span className={score === undefined ? 'game-val empty' : 'game-val'} aria-live="polite">
          {score ?? '–'}<small>/{game.max}</small>
        </span>
        <button type="button" className="round-btn" aria-label="One more" onClick={() => setScore((v) => Math.min(game.max, (v ?? start) + 1))}>+</button>
        <button className="btn-filled" disabled={score === undefined} onClick={save}>Save Score</button>
      </div>
      {msg && (
        <div className="game-msg" role="status">
          <span>{msg.text}</span>
          <button className="text-btn strong" onClick={undo}>Undo</button>
        </div>
      )}
    </>
  )
}
