import { useState } from 'react'
import type { Club } from '../domain/types'
import { displayDistance, greenMiddle } from '../geo/geo'
import { useLive } from '../state/live'
import { activeRound, caddyAdvice, holeView } from '../state/round'
import { useStore } from '../state/store'
import { unitShort } from './format'
import { ChevronLeft } from './icons'

export function CaddyScreen({ onHole }: { onHole: () => void }) {
  const { data } = useStore()
  const { loc, target } = useLive()
  const [picked, setPicked] = useState<string | undefined>()
  const active = activeRound(data)

  if (!active) {
    return (
      <div className="page">
        <h1 className="large-title">Caddy</h1>
        <p className="secondary">Start a round on the Hole tab and your caddy will pick clubs for every shot.</p>
      </div>
    )
  }

  const view = holeView(active.round, active.course)
  const { hole, idx } = view
  const units = data.settings.units
  const u = unitShort(units)
  const player = loc.fix?.position
  const { advice, yards, farAway } = caddyAdvice(data, view, player, loc.quality, target)
  const middle = greenMiddle(hole.green)
  const show = (to?: [number, number]) => (player && to ? `${displayDistance(player, to, units)} ${u}` : '–')

  // Three clubs to choose from: the pick, one shorter and one longer.
  const clubs = data.bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => a.carry - b.carry)
  const pickIdx = advice?.club ? clubs.findIndex((c) => c.id === advice.club!.id) : -1
  const choices: Club[] = pickIdx >= 0 ? clubs.slice(Math.max(0, pickIdx - 1), pickIdx + 2) : []
  const chosen = choices.find((c) => c.id === picked) ?? advice?.club
  const yardsRounded = yards !== undefined ? Math.round(yards) : undefined

  let why = ''
  if (!loc.fix) why = 'Waiting for GPS.'
  else if (loc.quality !== 'good') why = 'GPS is weak, so the caddy is holding off until your position is sure.'
  else if (farAway) why = "You're away from this hole. Walk to your ball and the caddy will pick a club."
  else if (!middle && !target) why = 'Map this green on the Hole tab, or tap a target, and the caddy will pick a club.'
  else if (advice) {
    const where = target ? 'your target' : 'the middle of the green'
    if (advice.kind === 'putt') why = "You're right by the green. Putt if it's smooth, chip if there's fringe in the way."
    else if (advice.kind === 'pitch') why = `A soft pitch with your ${advice.club?.name} to ${where}.`
    else if (advice.kind === 'layup') why = `It's ${yardsRounded} yd to ${where}, more than your longest club. Lay up with your ${advice.club?.name} to a spot you like.`
    else if (advice.kind === 'driver') why = `Driver off the tee. Tap the map to see a club for a lay-up spot instead.`
    else if (advice.kind === 'between') why = `${yardsRounded} yd to ${where} sits between your ${advice.club?.name} (${advice.club?.carry}) and ${advice.alternative?.name} (${advice.alternative?.carry}). ${advice.club?.name} is closer.`
    else why = `${yardsRounded} yd to ${where}. Your ${advice.club?.name} carries ${advice.club?.carry}.`
  }

  return (
    <div className="page">
      <div className="nav-row">
        <button className="text-btn" onClick={onHole}><ChevronLeft size={22} /> Hole {idx + 1}</button>
      </div>
      <h1 className="large-title">Caddy</h1>

      <div className="card hero-card">
        <div className="hero-top">
          <div className="stack">
            <span className="label">Hit</span>
            <span className="hero-club">{chosen?.name ?? advice?.label ?? '–'}</span>
          </div>
          <div className="stack end">
            <span className="label">{target ? 'To target' : 'To middle'}</span>
            <span className="hero-yards">{yardsRounded !== undefined && loc.quality === 'good' ? displayYards(yardsRounded, units) : '–'}</span>
          </div>
        </div>
        <p className="body">{why}</p>
      </div>

      {choices.length > 1 && (
        <>
          <span className="group-label">Club</span>
          <div className="segmented" role="group" aria-label="Club">
            {choices.map((c) => (
              <button key={c.id} type="button" aria-pressed={c.id === chosen?.id} onClick={() => setPicked(c.id)}>
                {c.name}
              </button>
            ))}
          </div>
          {chosen && yardsRounded !== undefined && (
            <p className="footnote">
              {chosen.name} carries {chosen.carry} yd:{' '}
              {chosen.carry === yardsRounded ? 'right on it.' : chosen.carry > yardsRounded ? `${chosen.carry - yardsRounded} yd past.` : `${yardsRounded - chosen.carry} yd short.`}
            </p>
          )}
        </>
      )}

      <span className="group-label">Distances</span>
      <div className="group">
        <div className="row-item"><span>Front</span><b>{show(hole.green.front)}</b></div>
        <div className="row-item"><span>Middle</span><b>{show(middle)}</b></div>
        <div className="row-item"><span>Back</span><b>{show(hole.green.back)}</b></div>
        {target && <div className="row-item"><span>Target</span><b>{show(target)}</b></div>}
      </div>
      <p className="footnote">Based on the carry distances in your bag. Wind and slope come in a later update.</p>
    </div>
  )
}

function displayYards(yards: number, units: 'yards' | 'meters') {
  return units === 'yards' ? yards : Math.round(yards * 0.9144)
}
