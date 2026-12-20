import { useMemo, useState } from 'react'
import type { PracticeArea } from '../domain/practice'
import { AREA_NAMES, gameRecord, gamesFor, MAX_SCORES_PER_GAME, scoreMessage } from '../domain/practiceGames'
import type { PracticeGame, PracticeScore } from '../domain/practiceGames'
import { useStore } from '../state/store'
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
    </>
  )
}

function GameCard({ game, level, open, onToggle }: { game: PracticeGame; level?: number; open: boolean; onToggle: () => void }) {
  const { data, update } = useStore()
  const rec = useMemo(() => gameRecord(game, data.practice, level), [game, data.practice, level])
  const [score, setScore] = useState<number | undefined>()
  const [msg, setMsg] = useState<{ text: string; id: string }>()

  const save = () => {
    if (score === undefined) return
    const s: PracticeScore = { id: newId(), gameId: game.id, score, at: Date.now() }
    setMsg({ text: scoreMessage(game, score, rec), id: s.id })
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
          <div className="game-entry">
            <button type="button" className="round-btn" aria-label="One less" onClick={() => setScore((v) => Math.max(0, (v ?? rec.toBeat) - 1))}>−</button>
            <span className={score === undefined ? 'game-val empty' : 'game-val'} aria-live="polite">
              {score ?? '–'}<small>/{game.max}</small>
            </span>
            <button type="button" className="round-btn" aria-label="One more" onClick={() => setScore((v) => Math.min(game.max, (v ?? rec.toBeat) + 1))}>+</button>
            <button className="btn-filled" disabled={score === undefined} onClick={save}>Save Score</button>
          </div>
          {msg && (
            <div className="game-msg" role="status">
              <span>{msg.text}</span>
              <button className="text-btn strong" onClick={undo}>Undo</button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
