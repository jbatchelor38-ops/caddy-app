import { useState } from 'react'
import { aimForWind, compass, describeWind } from '../domain/playsLike'
import type { PlaysLike } from '../domain/playsLike'
import type { Club, Units } from '../domain/types'
import { displayDistance, greenMiddle } from '../geo/geo'
import { useLive } from '../state/live'
import { activeRound, holeView } from '../state/round'
import { useStore } from '../state/store'
import { useCaddy } from '../state/useCaddy'
import { unitShort } from './format'
import { ChevronLeft } from './icons'

export function CaddyScreen({ onHole }: { onHole: () => void }) {
  const { data } = useStore()
  const { loc, target, weather, weatherStatus, refreshWeather } = useLive()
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

  return <CaddyView view={holeView(active.round, active.course)} onHole={onHole} picked={picked} setPicked={setPicked} live={{ loc, target, weather, weatherStatus, refreshWeather }} />
}

function CaddyView({ view, onHole, picked, setPicked, live }: {
  view: ReturnType<typeof holeView>
  onHole: () => void
  picked?: string
  setPicked: (id: string) => void
  live: Pick<ReturnType<typeof useLive>, 'loc' | 'target' | 'weather' | 'weatherStatus' | 'refreshWeather'>
}) {
  const { data } = useStore()
  const { loc, target, weather, weatherStatus, refreshWeather } = live
  const { hole, idx } = view
  const units = data.settings.units
  const u = unitShort(units)
  const player = loc.fix?.position
  const { advice, yards, farAway, playsLike: pl } = useCaddy(view)
  const middle = greenMiddle(hole.green)
  const show = (to?: [number, number]) => (player && to ? `${displayDistance(player, to, units)} ${u}` : '–')

  // Three clubs to choose from: the pick, one shorter and one longer.
  const clubs = data.bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => a.carry - b.carry)
  const pickIdx = advice?.club ? clubs.findIndex((c) => c.id === advice.club!.id) : -1
  const choices: Club[] = pickIdx >= 0 ? clubs.slice(Math.max(0, pickIdx - 1), pickIdx + 2) : []
  const chosen = choices.find((c) => c.id === picked) ?? advice?.club
  const yardsRounded = yards !== undefined ? Math.round(yards) : undefined
  // The club is picked for this: plays-like when known, else the straight distance.
  const pickYards = pl ? pl.playsLike : yardsRounded
  const plays = pl && pl.playsLike !== yardsRounded ? ` (plays like ${pl.playsLike})` : ''
  const aim = pl ? aimForWind(pl) : undefined

  let why = ''
  if (!loc.fix) why = 'Waiting for GPS.'
  else if (loc.quality !== 'good') why = 'GPS is weak, so the caddy is holding off until your position is sure.'
  else if (farAway) why = "You're away from this hole. Walk to your ball and the caddy will pick a club."
  else if (!middle && !target) why = 'Map this green on the Hole tab, or tap a target, and the caddy will pick a club.'
  else if (advice) {
    const where = target ? 'your target' : 'the middle of the green'
    if (advice.kind === 'putt') why = "You're right by the green. Putt if it's smooth, chip if there's fringe in the way."
    else if (advice.kind === 'pitch') why = `A soft pitch with your ${advice.club?.name} to ${where}.`
    else if (advice.kind === 'layup') why = `It's ${yardsRounded} yd${plays} to ${where}, more than your longest club. Lay up with your ${advice.club?.name} to a spot you like.`
    else if (advice.kind === 'driver') why = `Driver off the tee. Tap the map to see a club for a lay-up spot instead.`
    else if (advice.kind === 'between') why = `${yardsRounded} yd${plays} to ${where} sits between your ${advice.club?.name} (${advice.club?.carry}) and ${advice.alternative?.name} (${advice.alternative?.carry}). ${advice.club?.name} is closer.`
    else why = `${yardsRounded} yd${plays} to ${where}. Your ${advice.club?.name} carries ${advice.club?.carry}.`
    if (aim && advice.kind !== 'putt') why += ` ${aim} for the crosswind.`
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
            <span className="label">{pl ? 'Plays like' : target ? 'To target' : 'To middle'}</span>
            <span className="hero-yards">{pickYards !== undefined && loc.quality === 'good' ? displayYards(pickYards, units) : '–'}</span>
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
          {chosen && pickYards !== undefined && (
            <p className="footnote">
              {chosen.name} carries {chosen.carry} yd:{' '}
              {chosen.carry === pickYards ? 'right on' : chosen.carry > pickYards ? `${chosen.carry - pickYards} yd past` : `${pickYards - chosen.carry} yd short of`}
              {pl ? ' the plays-like distance.' : ' the distance.'}
            </p>
          )}
        </>
      )}

      {pl && loc.quality === 'good' && <PlaysLikeMath pl={pl} units={units} target={Boolean(target)} />}

      <span className="group-label">Conditions</span>
      <div className="group">
        <div className="row-item">
          <span>Wind</span>
          <b>
            {weather
              ? weather.windMph < 1 ? 'Calm' : `${Math.round(weather.windMph)} mph from ${compass(weather.windFromDeg)}${weather.gustMph && weather.gustMph >= weather.windMph + 5 ? `, gusts ${Math.round(weather.gustMph)}` : ''}`
              : weatherStatus === 'loading' ? 'Checking…' : 'Not available'}
          </b>
        </div>
        {weather?.tempF !== undefined && <div className="row-item"><span>Temperature</span><b>{Math.round(weather.tempF)}°F</b></div>}
        {weatherStatus === 'error' && (
          <button className="row-item link" onClick={refreshWeather}><span>Couldn't get the weather. Try again</span></button>
        )}
      </div>
      {!data.settings.useWind && !data.settings.useElevation && !data.settings.useTemperature && (
        <p className="footnote">Plays-like is off. Turn wind, slope and temperature on in Courses &amp; Settings.</p>
      )}

      <span className="group-label">Distances</span>
      <div className="group">
        <div className="row-item"><span>Front</span><b>{show(hole.green.front)}</b></div>
        <div className="row-item"><span>Middle</span><b>{show(middle)}</b></div>
        <div className="row-item"><span>Back</span><b>{show(hole.green.back)}</b></div>
        {target && <div className="row-item"><span>Target</span><b>{show(target)}</b></div>}
      </div>
      <p className="footnote">
        Club picks use the carry distances in your bag. Plays-like is an estimate: wind from Open-Meteo,
        ground height from USGS, the rules of thumb tour caddies use. Wind on the course can differ from
        the forecast, so trust what you feel too.
      </p>
    </div>
  )
}

function displayYards(yards: number, units: Units) {
  return units === 'yards' ? yards : Math.round(yards * 0.9144)
}

const signed = (n: number, units: Units) => {
  const v = displayYards(Math.abs(n), units)
  return v === 0 ? '±0' : `${n > 0 ? '+' : '−'}${v}`
}

/** Shows the sum behind the plays-like number, one line per adjustment. */
function PlaysLikeMath({ pl, units, target }: { pl: PlaysLike; units: Units; target: boolean }) {
  const u = unitShort(units)
  const wind = describeWind(pl)
  const aim = aimForWind(pl)
  return (
    <>
      <span className="group-label">Plays like</span>
      <div className="group">
        <div className="row-item"><span>{target ? 'To target' : 'To middle'}</span><b>{displayYards(Math.round(pl.yards), units)} {u}</b></div>
        {pl.wind !== undefined && (
          <div className="row-item">
            <span className="stack"><span>Wind</span><span className="secondary small">{wind}</span></span>
            <b>{signed(pl.wind, units)}</b>
          </div>
        )}
        {pl.elevation !== undefined && pl.riseFt !== undefined && (
          <div className="row-item">
            <span className="stack">
              <span>{pl.riseFt > 0 ? 'Uphill' : pl.riseFt < 0 ? 'Downhill' : 'Flat'}</span>
              <span className="secondary small">{Math.abs(pl.riseFt)} ft {pl.riseFt >= 0 ? 'up' : 'down'} to {target ? 'the target' : 'the green'}</span>
            </span>
            <b>{signed(pl.elevation, units)}</b>
          </div>
        )}
        {pl.temperature !== undefined && pl.tempF !== undefined && (
          <div className="row-item">
            <span className="stack"><span>Temperature</span><span className="secondary small">{pl.tempF}°F{pl.tempF < 70 ? ', heavier air' : pl.tempF > 70 ? ', lighter air' : ''}</span></span>
            <b>{signed(pl.temperature, units)}</b>
          </div>
        )}
        <div className="row-item"><span><b>Plays like</b></span><b className="accent">{displayYards(pl.playsLike, units)} {u}</b></div>
      </div>
      <p className="footnote">
        Headwind adds about 1% per mph, tailwind takes off about half that. Every 3 ft up adds a yard.
        Each 10°F under 70 adds about 1.5%.{aim ? ` ${aim}: the crosswind moves the ball about ${pl.driftYards} yd.` : ''}
      </p>
    </>
  )
}
