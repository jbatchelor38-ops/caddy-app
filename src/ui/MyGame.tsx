import { useRef, useState } from 'react'
import { mergeImport, parse18Birdies } from '../data/import18birdies'
import type { Import18Result } from '../data/import18birdies'
import { measureShot, rollYards, statsForClub } from '../domain/learning'
import type { ClubStats } from '../domain/learning'
import type { Club } from '../domain/types'
import { gameSummary, setShotExcluded, shotsForClub } from '../state/game'
import { useStore } from '../state/store'
import { ChevronLeft } from './icons'

const MAX_FILE_BYTES = 20 * 1024 * 1024

/** What the caddy has learned from your rounds and shots, shown as tiles under the bag. */
export function GameTiles({ game }: { game: ReturnType<typeof gameSummary> }) {
  const { data, update } = useStore()
  // The last "Use N" tap, so it can be taken back.
  const [changed, setChanged] = useState<{ id: string; name: string; from: number; to: number }>()
  const { scoring: sc, fairways, greens } = game
  const fwPct = fairways.tracked ? Math.round((fairways.hit / fairways.tracked) * 100) : undefined
  const girPct = greens.tracked ? Math.round((greens.hit / greens.tracked) * 100) : undefined
  // Nothing learned yet: importing old rounds is the quickest start.
  const empty = data.shots.length === 0 && data.history.length === 0
  const setCarry = (id: string, carry: number) =>
    update((d) => ({ ...d, bag: d.bag.map((x) => (x.id === id ? { ...x, carry } : x)) }))
  const suggestions = game.suggestions.filter((s) => s.club.enabled && s.club.id !== changed?.id)

  return (
    <>
      <span className="group-label">My Game</span>
      {empty ? (
        <p className="footnote">
          Log shots from the Caddy tab and import your 18Birdies rounds below. Your averages,
          fairways, greens and misses will show up here.
        </p>
      ) : (
        <>
          <div className="tiles">
            <div className="tile"><span>Avg score</span><b>{sc.average ?? '–'}</b></div>
            <div className="tile"><span>Fairways</span><b>{fwPct !== undefined ? `${fwPct}%` : '–'}</b></div>
            <div className="tile"><span>GIR</span><b>{girPct !== undefined ? `${girPct}%` : '–'}</b></div>
            <div className="tile"><span>Putts/rd</span><b>{sc.puttsPerRound ?? '–'}</b></div>
          </div>
          <p className="footnote">
            From your last 10 full 18-hole rounds{sc.best ? `. Best: ${sc.best}` : ''}. {sc.rounds} round{sc.rounds === 1 ? '' : 's'} and{' '}
            {data.shots.length} shot{data.shots.length === 1 ? '' : 's'} so far.
          </p>
        </>
      )}

      {changed && (
        <div className="group sugg-card">
          <span className="small">Changed your {changed.name} from {changed.from} to {changed.to}.</span>
          <button className="btn-small" onClick={() => { setCarry(changed.id, changed.from); setChanged(undefined) }}>Undo</button>
        </div>
      )}
      {suggestions.map((sugg) => (
        <div key={sugg.club.id} className="group sugg-card">
          <span className="small">
            <b>{sugg.club.name}: carries about {sugg.yards}, not {sugg.club.carry}.</b> From {sugg.stats.count} shots,
            with {sugg.roll} yd taken off for roll. Were some partial swings? Tap the club above to switch those off first.
          </span>
          <button
            className="btn-small"
            onClick={() => { setCarry(sugg.club.id, sugg.yards); setChanged({ id: sugg.club.id, name: sugg.club.name, from: sugg.club.carry, to: sugg.yards }) }}
          >Use {sugg.yards}</button>
        </div>
      ))}

      {game.insights.length > 0 && (
        <div className="tiles insights">
          {game.insights.map((i) => (
            <div key={i.title} className="tile wide">
              <b>{i.title}</b>
              <span>{i.detail}</span>
            </div>
          ))}
        </div>
      )}

      <Import18 />
    </>
  )
}

export function ClubShots({ club, stats, onBack }: { club: Club; stats: ClubStats[]; onBack: () => void }) {
  const { data, update } = useStore()
  const shots = shotsForClub(data, club)
  const s = statsForClub(stats, club)
  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Bag</button></div>
        <h1 className="large-title">{club.name}</h1>
      </header>
      {s && s.count > 0 && (
        <div className="tiles">
          <div className="tile"><span>In your bag</span><b>{club.carry || '–'}</b></div>
          <div className="tile mine"><span>Tracked avg</span><b>{s.count >= 3 ? Math.round(s.average) : '–'}</b></div>
          <div className="tile"><span>Usual range</span><b className="range">{s.count >= 3 ? `${Math.round(s.low)}–${Math.round(s.high)}` : '–'}</b></div>
          <div className="tile"><span>Shots</span><b>{s.count}</b></div>
        </div>
      )}
      {s && s.count > 0 && (
        <p className="footnote">
          Measured by GPS from where you hit to where the ball stopped, so it includes roll
          {rollYards(club.name) === undefined ? '' : ` (about ${rollYards(club.name)} yd with this club)`}.
          {s.dropped ? ` ${s.dropped} shot${s.dropped === 1 ? '' : 's'} far from your bag number (chips, tops, punch outs) left out.` : ''}
          {s.count < 3 ? ' Three good shots are needed for an average.' : ''}
        </p>
      )}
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

  // Already imported: say so, so it's clear the app remembers.
  const imported = data.history.filter((h) => h.source === '18birdies')
  const importedShots = data.shots.filter((s) => s.source === '18birdies').length
  const lastImport = imported.reduce((m, h) => Math.max(m, h.importedAt ?? 0), 0)
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

  return (
    <>
      <span className="group-label">Import from 18Birdies</span>
      {imported.length > 0 ? (
        <p className="footnote">
          <b>{imported.length} {imported.length === 1 ? 'round' : 'rounds'} and {importedShots} {importedShots === 1 ? 'shot' : 'shots'} imported{lastImport ? ` on ${day(lastImport)}` : ''}.</b> They're
          saved in this app on this device, so there's no need to import again unless you have new
          rounds to add. Each device (and Safari versus the Home Screen app) keeps its own copy: use
          Save Backup and Restore to move them.
        </p>
      ) : (
        <p className="footnote">
          On 18birdies.com/download-account-data, sign in and tap Request My Data. Then pick the
          18Birdies_archive.json file here. Only your rounds and shots are read, on this phone. Your
          account details, friends and chats in that file are ignored. You only need to do this once.
        </p>
      )}
      <button className="btn-tinted" onClick={() => input.current?.click()}>{imported.length ? 'Import Newer Rounds' : 'Choose 18Birdies File'}</button>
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
                // Count against what's saved now; the update merges the same way.
                const added = mergeImport(data, pending)
                update((d) => mergeImport(d, pending).data)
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
