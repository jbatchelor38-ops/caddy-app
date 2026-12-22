import { useMemo, useState } from 'react'
import { statsForClub } from '../domain/learning'
import type { Club } from '../domain/types'
import { gameSummary } from '../state/game'
import { newId } from '../state/helpers'
import { StoreContext, useStore } from '../state/store'
import { BackupNudge } from './Backup'
import { ChevronRight } from './icons'
import { CarrySuggestions, ClubShots, MyGameScreen } from './MyGame'
import { ClubFinder, GappingScreen } from './Gapping'
import { gapReport } from '../domain/gapping'
import { StatsScreen } from './StatsScreen'
import { clubsToWatch } from '../domain/profile'
import { displayYards } from './format'
import { useWide } from './useWide'
import { activeRound } from '../state/round'
import { inTournament } from '../domain/tournament'

/** Fewer good shots than this and a club's tracked average isn't shown. */
const MIN_FOR_AVERAGE = 3

const SG_SHORT = { offTee: 'driving', approach: 'approaches', shortGame: 'short game', putting: 'putting' } as const

const plusIndex = (v: number) => (v < 0 ? `+${(-v).toFixed(1)}` : v.toFixed(1))

const AXIS_MIN = 30
const AXIS_MAX = 280
const pct = (y: number) => `${(Math.min(Math.max(y, AXIS_MIN), AXIS_MAX) - AXIS_MIN) / (AXIS_MAX - AXIS_MIN) * 100}%`

export function BagScreen() {
  const store = useStore()
  // Tournament Mode: past rounds only. Working with today's shots, or turning a distance into a club, isn't allowed.
  const playing = activeRound(store.data)?.round
  const rules = inTournament(playing)
  const before = useMemo(() => (rules && playing ? { ...store.data, shots: store.data.shots.filter((s) => s.roundId !== playing.id) } : store.data), [store.data, rules, playing])
  const value = useMemo(() => ({ ...store, data: before }), [store, before])
  return <StoreContext.Provider value={value}><Bag rules={rules} /></StoreContext.Provider>
}

function Bag({ rules }: { rules: boolean }) {
  const { data, update } = useStore()
  const [editing, setEditing] = useState(false)
  const [openClub, setOpenClub] = useState<string | undefined>()
  const game = useMemo(() => gameSummary(data), [data])
  const clubs = data.bag
  const setClubs = (bag: Club[]) => update((d) => ({ ...d, bag }))
  const change = (id: string, patch: Partial<Club>) => setClubs(clubs.map((c) => (c.id === id ? { ...c, ...patch } : c)))

  // While editing, keep rows where they are so nothing jumps as you type.
  const [order, setOrder] = useState(() => sortIds(clubs))
  const sorted = [
    ...order.map((id) => clubs.find((c) => c.id === id)).filter((c): c is Club => Boolean(c)),
    ...clubs.filter((c) => !order.includes(c.id)),
  ]

  const shown = sorted.filter((c) => c.enabled)
  const mine = (c: Club) => {
    const st = statsForClub(game.stats, c)
    return st && st.count >= MIN_FOR_AVERAGE ? st : undefined
  }
  const anyMine = shown.some((c) => mine(c))
  // The headline numbers, so the card says something before it's opened.
  const index = game.tracking.handicap.index
  const girPct = game.greens.tracked ? Math.round((game.greens.hit / game.greens.tracked) * 100) : undefined
  const weakest = game.tracking.sg.weakest
  const workOn = weakest ? `Most strokes to gain: ${SG_SHORT[weakest]}` : ''
  const glanceSpoken = [
    index !== undefined ? `Handicap ${plusIndex(index)}` : 'No handicap yet',
    game.scoring.average !== undefined ? `average score ${game.scoring.average}` : '',
    girPct !== undefined ? `${girPct}% greens` : '',
    game.scoring.puttsPerRound !== undefined ? `${game.scoring.puttsPerRound} putts a round` : '',
    workOn,
  ].filter(Boolean).join(', ')
  const gaps = useMemo(() => gapReport(data.bag, game.stats, false), [data.bag, game.stats])
  const [gapping, setGapping] = useState(false)
  const [page, setPage] = useState<'game' | 'stats'>()
  const open = data.bag.find((c) => c.id === openClub)
  const wide = useWide()
  const watch = useMemo(
    () => clubsToWatch(data.shots, data.bag, game.stats, (y) => displayYards(y, data.settings.units)),
    [data.shots, data.bag, game.stats, data.settings.units],
  )
  /** One thing open at a time: a club, a page, or Club Gapping. */
  const show = (to: { club?: string; page?: 'game' | 'stats'; gapping?: boolean }) => {
    setOpenClub(to.club)
    setPage(to.page)
    setGapping(Boolean(to.gapping))
  }
  const detail = gapping ? (
    <GappingScreen
      onBack={() => show({})}
      onEdit={() => {
        show({})
        setOrder(sortIds(clubs))
        setEditing(true)
      }}
    />
  ) : page === 'stats' ? (
    <StatsScreen onBack={() => show({ page: 'game' })} />
  ) : page === 'game' ? (
    <MyGameScreen onBack={() => show({})} onStats={() => show({ page: 'stats' })} />
  ) : open ? (
    <ClubShots club={open} stats={game.stats} onBack={() => show({})} />
  ) : undefined
  // Unfolded, the bag stays on the left and what you open sits beside it.
  const split = wide && !editing
  if (detail && !split) return detail
  const at = gapping ? 'gapping' : (page ?? open?.id ?? 'game')

  return (
    <div className="page">
      <header className="page-head">
        <div className="stack">
          <h1 className="large-title">My Game</h1>
          <span className="secondary">Your stats and your clubs</span>
        </div>
        <div className="head-row">
          <div className="chips">
            {editing ? (
              <span className="chip">{clubs.filter((c) => c.enabled).length} clubs in the bag</span>
            ) : (
              <>
                <span className="chip"><i /> Your carry</span>
                {anyMine && <span className="chip"><i className="mine" /> Avg with roll</span>}
              </>
            )}
          </div>
          <button
            className="btn-pill"
            onClick={() => {
              setOrder(sortIds(clubs))
              setEditing(!editing)
            }}
          >{editing ? 'Done' : 'Edit Clubs'}</button>
        </div>
      </header>
      {!editing && <BackupNudge />}
      <div className={split ? 'two-col split' : 'one-col'}>
      <div className="col">
      {!editing && (
        <button className="group feature-card" onClick={() => show({ page: 'game' })} aria-label={`Scoring and Handicap. ${glanceSpoken}. Open.`}>
          <span className="feature-head">
            <span className="stack">
              <span className="feature-title">Scoring &amp; Handicap</span>
              <span className="secondary small">{workOn || 'Handicap, strokes gained, stats and trends'}</span>
            </span>
            <ChevronRight size={16} />
          </span>
          <span className="tiles" aria-hidden="true">
            <span className="tile mine"><span>Handicap</span><b>{index !== undefined ? plusIndex(index) : '–'}</b></span>
            <span className="tile"><span>Avg score</span><b>{game.scoring.average ?? '–'}</b></span>
            <span className="tile"><span>GIR</span><b>{girPct !== undefined ? `${girPct}%` : '–'}</b></span>
            <span className="tile"><span>Putts/rd</span><b>{game.scoring.puttsPerRound ?? '–'}</b></span>
          </span>
        </button>
      )}
      {!editing && (rules ? <p className="footnote">Tournament Mode is on, so these are your numbers from before today, and Which Club? is off.</p> : <ClubFinder clubs={gaps.clubs} />)}
      {!editing && <span className="group-label">My Bag · carry in the air, normal swing</span>}

      {editing ? (
        <>
          <div className="group">
            {sorted.map((c) => (
              <div key={c.id} className={c.enabled ? 'row-item club-edit' : 'row-item club-edit off'}>
                <input aria-label="Club name" value={c.name} onChange={(e) => change(c.id, { name: e.target.value })} />
                <input
                  aria-label={`${c.name} carry in yards`}
                  type="number"
                  inputMode="numeric"
                  value={c.carry || ''}
                  onChange={(e) => change(c.id, { carry: Number(e.target.value) || 0 })}
                />
                <span className="secondary">yd</span>
                <label className="switch">
                  <input type="checkbox" checked={c.enabled} onChange={(e) => change(c.id, { enabled: e.target.checked })} />
                  <span className="visually-hidden">{c.name} in bag</span>
                </label>
                <button className="icon-btn destructive" aria-label={`Remove ${c.name}`} onClick={() => setClubs(clubs.filter((x) => x.id !== c.id))}>−</button>
              </div>
            ))}
          </div>
          <button className="btn-tinted" onClick={() => setClubs([...clubs, { id: newId('club'), name: 'New Club', carry: 0, enabled: true }])}>
            Add Club
          </button>
          <p className="footnote">Switch a club off to leave it out of the caddy's picks without deleting it.</p>
        </>
      ) : (
        <div className="group bag-chart">
          <div className="axis" aria-hidden="true">
            <span className="club-name">Club</span>
            <span className="axis-track">
              {[50, 100, 150, 200, 250].map((y) => <span key={y} style={{ left: pct(y) }}>{y}</span>)}
            </span>
            <span className="carry">Yards</span>
          </div>
          {shown.map((c) => {
            const m = mine(c)
            return (
              <button
                key={c.id}
                className={split && at === c.id ? 'bag-row on' : 'bag-row'}
                aria-current={split && at === c.id ? 'true' : undefined}
                onClick={() => show({ club: c.id })}
                aria-label={`${c.name}: ${c.carry || 'no'} yards in your bag${m ? `, your tracked average ${Math.round(m.average)} from ${m.count} shots` : ''}. Show shots.`}
              >
                <span className="club-name">{c.name}</span>
                <span className="axis-track bar" aria-hidden="true">
                  <span className="bar-fill" style={{ width: pct(c.carry) }} />
                  <span className="bar-dot" style={{ left: pct(c.carry) }} />
                  {m && <span className="bar-mine" style={{ left: pct(m.average) }} />}
                </span>
                <span className="carry-stack" aria-hidden="true">
                  <span className="carry">{c.carry || '–'}</span>
                  {m && <span className="mine">{Math.round(m.average)}</span>}
                </span>
              </button>
            )
          })}
          {anyMine && <p className="bag-note">Blue is your tracked average from logged shots, roll included.</p>}
        </div>
      )}

      {!editing && watch.length > 0 && (
        <>
          <span className="group-label">Worth Watching</span>
          <div className="group">
            {watch.map((w) => (
              <button key={w.club.id} className="row-item link" onClick={() => show({ club: w.club.id })}>
                <span className="stack"><span>{w.club.name}</span><span className="secondary small">{w.why.replace(/^./, (ch) => ch.toUpperCase())}</span></span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </>
      )}

      {!editing && !rules && <CarrySuggestions game={game} onOpenClub={(id) => show({ club: id })} />}

      {!editing && (
        <button
          className="group feature-card spaced"
          onClick={() => show({ gapping: true })}
          aria-label={`Club Gapping. ${gaps.count} clubs${gaps.averageGap ? `, average gap ${gaps.averageGap} yards` : ''}, ${gaps.issues.length} to look at${gaps.issues[0] ? `: ${gaps.issues[0].title}` : ''}. Open.`}
        >
          <span className="feature-head">
            <span className="stack">
              <span className="feature-title">Club Gapping</span>
              <span className="secondary small">
                {gaps.clubs.length < 2 ? 'Add carries to see your gaps' : gaps.issues[0] ? gaps.issues[0].title : 'Nicely spread, no holes or doubles'}
              </span>
            </span>
            <ChevronRight size={16} />
          </span>
          <span className="tiles three" aria-hidden="true">
            <span className="tile"><span>Clubs</span><b>{gaps.count}</b></span>
            <span className="tile"><span>Avg gap</span><b>{gaps.averageGap ?? '–'}</b></span>
            <span className={gaps.issues.length ? 'tile weakest' : 'tile'}><span>To look at</span><b>{gaps.issues.length}</b></span>
          </span>
        </button>
      )}
      </div>
      {split && (
        <div key={at} className="pane">
          {detail ?? <MyGameScreen onBack={() => show({})} onStats={() => show({ page: 'stats' })} />}
        </div>
      )}
      </div>
    </div>
  )
}

function sortIds(clubs: Club[]): string[] {
  return clubs.slice().sort((a, b) => b.carry - a.carry).map((c) => c.id)
}
