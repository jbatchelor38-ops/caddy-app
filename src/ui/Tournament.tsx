import { useState } from 'react'
import { RULE_URL, STILL_ON, TURNED_OFF } from '../domain/tournament'
import type { Course, Round } from '../domain/types'
import { displayDistance, greenMiddle, trueMiddle } from '../geo/geo'
import { withRound } from '../state/helpers'
import { useLive } from '../state/live'
import { lastFinished } from '../state/game'
import type { holeView } from '../state/round'
import { useStore } from '../state/store'
import { useCaddy } from '../state/useCaddy'
import { AskSheet } from './AskSheet'
import { CaddyLogSheet } from './CaddyLog'
import { unitShort } from './format'
import { GoalCard } from './Goal'
import { HazardList } from './HazardList'
import { MicIcon, NoteIcon } from './icons'
import { LastShot } from './LastShot'

const LOCAL_RULES = 'Each competition sets its own rules, and some don\u2019t allow phones or distance apps at all. Check with the committee before you play.'

/** What's off and what's on, for a referee or for you. */
function TournamentRules() {
  return (
    <div className="card rules-card">
      <h2 className="card-title">What&rsquo;s Off</h2>
      <ul className="ask-lines">{TURNED_OFF.map((t) => <li key={t}>{t}</li>)}</ul>
      <h2 className="card-title">What&rsquo;s On</h2>
      <ul className="ask-lines">{STILL_ON.map((t) => <li key={t}>{t}</li>)}</ul>
      <p className="footnote flush">
        Based on <a href={RULE_URL} target="_blank" rel="noreferrer">Rule 4.3 of the Rules of Golf</a>. {LOCAL_RULES}
      </p>
    </div>
  )
}

/** The switch, on New Round. */
export function TournamentSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <>
      <div className="group">
        <label className="row-item">
          <span className="stack">
            <span>Tournament Mode</span>
            <span className="secondary small">Distances and scoring only, no caddy advice</span>
          </span>
          <span className="switch"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /></span>
        </label>
      </div>
      {on && <TournamentRules />}
    </>
  )
}

/** The switch, on the Card tab during a round. Turning it off brings the advice back, so that's checked first. */
export function TournamentRow({ round }: { round: Round }) {
  const { update } = useStore()
  const [asking, setAsking] = useState(false)
  const set = (on: boolean) => {
    setAsking(false)
    update((d) => {
      const r = d.rounds.find((x) => x.id === round.id)
      return r ? withRound(d, { ...r, tournament: on || undefined }) : d
    })
  }
  if (asking) {
    return (
      <div className="group confirm" role="alert">
        <p>Turn off Tournament Mode? The caddy&rsquo;s advice comes back right away. If you&rsquo;re still playing in a competition, using it is likely a penalty.</p>
        <div className="btn-row">
          <button className="btn-filled" onClick={() => setAsking(false)}>Keep It On</button>
          <button className="btn-tinted" onClick={() => set(false)}>Turn Off</button>
        </div>
      </div>
    )
  }
  return (
    <div className="group">
      <label className="row-item">
        <span className="stack">
          <span>Tournament Mode</span>
          <span className="secondary small">{round.tournament ? 'On: distances and scoring only' : 'Distances and scoring only, no caddy advice'}</span>
        </span>
        <span className="switch"><input type="checkbox" checked={Boolean(round.tournament)} onChange={(e) => (e.target.checked ? set(true) : setAsking(true))} /></span>
      </label>
    </div>
  )
}

/** The Caddy tab in Tournament Mode: measured distances, and what's off. */
export function TournamentCaddy({ round, course, view }: { round: Round; course: Course; view: ReturnType<typeof holeView> }) {
  const { data } = useStore()
  const { loc, target } = useLive()
  const caddy = useCaddy(view)
  const [asking, setAsking] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const { hole, idx } = view
  const units = data.settings.units
  const u = unitShort(units)
  const player = loc.fix?.position
  const good = loc.quality === 'good' && !caddy.farAway
  const waiting = !greenMiddle(hole.green)
    ? 'This green isn\u2019t mapped, so there are no yardages. Scoring works.'
    : caddy.farAway
      ? 'You\u2019re not on this hole yet.'
      : !player
        ? 'Waiting for GPS.'
        : !good
          ? 'GPS is weak, so the distances are on hold until your position is sure.'
          : undefined
  const show = (to?: [number, number]) => (!to ? 'Not mapped' : player ? `${displayDistance(player, to, units)} ${u}` : '\u2013')
  const pin = round.pins?.[idx]
  const last = lastFinished(data, round, idx + 1)
  return (
    <div className="page">
      <header className="page-head">
        <h1 className="large-title">Caddy</h1>
        <div className="head-row">
          <div className="chips">
            <span className="chip on">Tournament Mode</span>
            <span className="chip">Hole {idx + 1} · {view.nine.name}{idx + 1 !== hole.number ? ` ${hole.number}` : ''}</span>
            <span className="chip">Par {hole.par}</span>
          </div>
        </div>
      </header>
      <div className="two-col">
        <div className="col">
          <div className="group" role="group" aria-label="Distances">
            {waiting ? <p className="row-item secondary">{waiting}</p> : (
              <>
                <div className="row-item"><span>Front</span><b>{show(hole.green.front)}</b></div>
                <div className="row-item"><span>Middle</span><b>{show(trueMiddle(hole.green))}</b></div>
                <div className="row-item"><span>Back</span><b>{show(hole.green.back)}</b></div>
                {pin && <div className="row-item"><span>Pin</span><b>{show(pin)}</b></div>}
                {target && <div className="row-item"><span>Spot you tapped</span><b>{show(target)}</b></div>}
              </>
            )}
          </div>
          {!waiting && <HazardList hazards={caddy.hazards} units={units} />}
          <button className="btn-tinted" onClick={() => setAsking(true)}><MicIcon size={18} /> Say a Score or a Note</button>
          {asking && <AskSheet round={round} course={course} view={view} caddy={caddy} onClose={() => setAsking(false)} />}
          <GoalCard round={round} holes={view.holes} />
          {last && <LastShot shot={last} units={units} />}
          <button className="btn-tinted" onClick={() => setLogOpen(true)}><NoteIcon /> Caddy Log: What Really Happened</button>
          {logOpen && <CaddyLogSheet round={round} course={course} hole={idx + 1} par={hole.par} defaults={{ onTee: caddy.onTee, shot: last }} onClose={() => setLogOpen(false)} />}
        </div>
        <div className="col">
          <TournamentRules />
          <p className="footnote">Everything comes back when you finish the round. To turn it off sooner, use the Card tab.</p>
        </div>
      </div>
    </div>
  )
}
