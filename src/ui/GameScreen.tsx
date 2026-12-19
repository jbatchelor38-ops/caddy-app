import { useMemo, useRef, useState } from 'react'
import { mergeImport, parse18Birdies } from '../data/import18birdies'
import type { Import18Result } from '../data/import18birdies'
import { MIN_SHOTS, measureShot, statsForClub } from '../domain/learning'
import type { Club } from '../domain/types'
import { gameSummary, setShotExcluded, shotsForClub } from '../state/game'
import { useStore } from '../state/store'
import { ChevronLeft, ChevronRight } from './icons'

const MAX_FILE_BYTES = 20 * 1024 * 1024

/** "My Game": what the caddy has learned, club distances, and importing old rounds. */
export function GameScreen({ onBack }: { onBack: () => void }) {
  const { data, update } = useStore()
  const game = useMemo(() => gameSummary(data), [data])
  const [openClub, setOpenClub] = useState<string | undefined>()
  const club = data.bag.find((c) => c.id === openClub)
  if (club) return <ClubShots club={club} onBack={() => setOpenClub(undefined)} />

  const { scoring: sc, fairways, greens } = game
  const fwPct = fairways.tracked ? Math.round((fairways.hit / fairways.tracked) * 100) : undefined
  const girPct = greens.tracked ? Math.round((greens.hit / greens.tracked) * 100) : undefined
  const clubs = data.bag.filter((c) => c.enabled).sort((a, b) => b.carry - a.carry)

  return (
    <div className="page">
      <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Bag</button></div>
      <div className="stack">
        <h1 className="large-title">My Game</h1>
        <span className="secondary">
          From {sc.rounds} full round{sc.rounds === 1 ? '' : 's'} and {data.shots.length} shot{data.shots.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="group stats four">
        <div><span>Average</span><b>{sc.average ?? '–'}</b></div>
        <div><span>Fairways</span><b>{fwPct !== undefined ? `${fwPct}%` : '–'}</b></div>
        <div><span>Greens</span><b>{girPct !== undefined ? `${girPct}%` : '–'}</b></div>
        <div><span>Putts</span><b>{sc.puttsPerRound ?? '–'}</b></div>
      </div>
      <p className="footnote">Average of your last 10 full 18-hole rounds{sc.best ? `. Best: ${sc.best}` : ''}.</p>

      <span className="group-label">What the caddy has learned</span>
      {game.insights.length === 0 ? (
        <p className="footnote">
          Nothing yet. Log shots from the Caddy tab, enter fairways on the scorecard, or import your
          18Birdies rounds below, and patterns will show up here.
        </p>
      ) : (
        <div className="group">
          {game.insights.map((i) => (
            <div key={i.title} className="row-item insight">
              <span className="stack"><b>{i.title}</b><span className="secondary small">{i.detail}</span></span>
            </div>
          ))}
        </div>
      )}

      <span className="group-label">Club distances</span>
      <div className="group">
        {clubs.map((c) => {
          const s = statsForClub(game.stats, c)
          const sugg = game.suggestions.find((x) => x.club.id === c.id)
          return (
            <div key={c.id} className="row-item club-dist">
              <button className="club-dist-main" onClick={() => setOpenClub(c.id)} aria-label={`${c.name} shots`}>
                <span className="stack">
                  <span>{c.name}</span>
                  <span className="secondary small">
                    {!s || s.logged === 0
                      ? 'No shots yet'
                      : s.count < 3
                        ? `${s.logged} shot${s.logged === 1 ? '' : 's'} so far, not enough to tell`
                        : `Goes ${Math.round(s.average)} on average${/driver|wood/i.test(c.name) ? ' with roll' : ''}, ${s.count} shots${s.count < MIN_SHOTS ? ' (early read)' : ''}`}
                  </span>
                </span>
                <span className="stack end">
                  <b>{c.carry}</b>
                  <span className="secondary small">in bag</span>
                </span>
                <ChevronRight size={16} />
              </button>
              {sugg && (
                <div className="sugg">
                  <span className="small">
                    Your {c.name} goes {sugg.yards}, not {c.carry}, over {sugg.stats.count} shots. Were some
                    of them partial swings? Tap the club to switch those off first.
                  </span>
                  <button
                    className="btn-small"
                    onClick={() => update((d) => ({ ...d, bag: d.bag.map((x) => (x.id === c.id ? { ...x, carry: sugg.yards } : x)) }))}
                  >Use {sugg.yards}</button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="footnote">
        Distances are measured by GPS from where you hit to where the ball stopped, so they include
        roll. Mishits far from your usual distance are left out. The caddy only suggests a change after
        {` ${MIN_SHOTS}`} good shots, and never for woods, where roll makes GPS distance a poor guide to carry.
      </p>

      <Import18 />
    </div>
  )
}

function ClubShots({ club, onBack }: { club: Club; onBack: () => void }) {
  const { data, update } = useStore()
  const shots = shotsForClub(data, club)
  return (
    <div className="page">
      <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> My Game</button></div>
      <h1 className="large-title">{club.name}</h1>
      {shots.length === 0 ? (
        <p className="footnote">No shots with this club yet. Log them from the Caddy tab during a round.</p>
      ) : (
        <>
          <div className="group">
            {shots.map((s) => {
              const r = measureShot(s)
              const side = r?.lateral !== undefined ? `${Math.abs(Math.round(r.lateral))} ${r.lateral >= 0 ? 'right' : 'left'}` : undefined
              const depth = r?.depth !== undefined ? `${Math.abs(Math.round(r.depth))} ${r.depth >= 0 ? 'long' : 'short'}` : undefined
              return (
                <label key={s.id} className={s.excluded ? 'row-item off' : 'row-item'}>
                  <span className="stack">
                    <span>{r ? `${Math.round(r.yards)} yd` : 'Not marked'}{side ? ` · ${side}` : ''}{depth ? `, ${depth}` : ''}</span>
                    <span className="secondary small">
                      {new Date(s.at).toLocaleDateString()}{s.hole ? ` · hole ${s.hole}` : ''}{s.source === '18birdies' ? ' · from 18Birdies' : ''}
                    </span>
                  </span>
                  <span className="switch">
                    <input
                      type="checkbox"
                      checked={!s.excluded}
                      onChange={(e) => update((d) => setShotExcluded(d, s.id, !e.target.checked))}
                    />
                    <span className="visually-hidden">Count this shot</span>
                  </span>
                </label>
              )
            })}
          </div>
          <p className="footnote">Switch off a shot that doesn't show your normal swing: a top, a punch out, a half swing.</p>
        </>
      )}
    </div>
  )
}

/** Picks an 18Birdies data file, shows what's in it, and adds it after a tap. */
function Import18() {
  const { data, update } = useStore()
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Import18Result>()
  const [msg, setMsg] = useState('')

  const load = async (f: File) => {
    setMsg('')
    setPending(undefined)
    if (f.size > MAX_FILE_BYTES) {
      setMsg('That file is too big to be an 18Birdies data file.')
      return
    }
    try {
      const parsed = parse18Birdies(JSON.parse(await f.text()), data.bag)
      setPending(parsed)
    } catch (e) {
      setMsg(e instanceof SyntaxError ? "That file couldn't be read. Pick 18Birdies_archive.json." : (e as Error).message)
    }
  }

  const year = (t?: number) => (t ? new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '')
  const tracked = pending?.history.filter((h) => h.fairways || h.greens || h.putts !== undefined).length ?? 0

  return (
    <>
      <span className="group-label">Import from 18Birdies</span>
      <p className="footnote">
        On 18birdies.com/download-account-data, sign in and tap Request My Data. Then pick the
        18Birdies_archive.json file here. Only your rounds and shots are read, on this phone. Your
        account details, friends and chats in that file are ignored.
      </p>
      <button className="btn-tinted" onClick={() => input.current?.click()}>Choose 18Birdies File</button>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void load(f)
        }}
      />
      {pending && (
        <div className="group confirm">
          <p>
            {pending.history.length} rounds from {year(pending.firstAt)} to {year(pending.lastAt)}, {tracked} with fairway,
            green or putt stats, and {pending.shots.length} tracked shots.
            {pending.unmatchedClubs.length > 0 &&
              ` Not in your bag: ${pending.unmatchedClubs.join(', ')}. Those shots are kept under their own name.`}
          </p>
          <div className="btn-row">
            <button
              className="btn-filled"
              onClick={() => {
                let added = { rounds: 0, shots: 0 }
                update((d) => {
                  const r = mergeImport(d, pending)
                  added = r
                  return r.data
                })
                setPending(undefined)
                setMsg(
                  added.rounds || added.shots
                    ? `Added ${added.rounds} rounds and ${added.shots} shots. Save a backup so they're safe.`
                    : 'Those rounds were already here, so nothing changed.',
                )
              }}
            >Import</button>
            <button className="btn-tinted" onClick={() => setPending(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p className="footnote">{msg}</p>}
    </>
  )
}
