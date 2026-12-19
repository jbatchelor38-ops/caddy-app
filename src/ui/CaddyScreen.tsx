import { useState } from 'react'
import { aimSide, describeWind, makesNoDifference } from '../domain/playsLike'
import type { PlaysLike } from '../domain/playsLike'
import type { Club, Units } from '../domain/types'
import { displayDistance, greenMiddle } from '../geo/geo'
import { useLive } from '../state/live'
import { activeRound, holeView } from '../state/round'
import { useStore } from '../state/store'
import { useCaddy } from '../state/useCaddy'
import { awayText, unitShort } from './format'
import { ChevronLeft } from './icons'

export function CaddyScreen({ onHole, onCourses }: { onHole: () => void; onCourses: () => void }) {
  const { data } = useStore()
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

  return <CaddyView view={holeView(active.round, active.course)} onHole={onHole} onCourses={onCourses} picked={picked} setPicked={setPicked} />
}

/** Yards in the user's units, rounded. */
function inUnits(yards: number, units: Units) {
  return units === 'yards' ? Math.round(yards) : Math.round(yards * 0.9144)
}

/** "Aim 6 yd right", capped so it never points far off at trouble. */
function aimText(pl: PlaysLike, units: Units): string | undefined {
  const side = aimSide(pl)
  if (!side || !pl.driftYards) return undefined
  if (pl.driftYards >= 12) return `Aim well ${side}, at the ${side} edge of the green`
  return `Aim ${inUnits(pl.driftYards, units)} ${unitShort(units)} ${side}`
}

function CaddyView({ view, onHole, onCourses, picked, setPicked }: {
  view: ReturnType<typeof holeView>
  onHole: () => void
  onCourses: () => void
  picked?: string
  setPicked: (id: string) => void
}) {
  const { data } = useStore()
  const { loc, target, weather, weatherStatus, refreshWeather } = useLive()
  const { hole, idx } = view
  const units = data.settings.units
  const u = unitShort(units)
  const d = (y: number) => `${inUnits(y, units)} ${u}`
  const player = loc.fix?.position
  const { advice, yards, farAway, playsLike: pl, clubInWind, clubUp, missing } = useCaddy(view)
  const middle = greenMiddle(hole.green)
  const show = (to?: [number, number]) => (player && to && !farAway ? `${displayDistance(player, to, units)} ${u}` : '–')
  const good = loc.quality === 'good'

  // Three clubs to choose from: the pick, one shorter and one longer.
  const clubs = data.bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => a.carry - b.carry)
  const pickIdx = advice?.club ? clubs.findIndex((c) => c.id === advice.club!.id) : -1
  const choices: Club[] = pickIdx >= 0 ? clubs.slice(Math.max(0, pickIdx - 1), pickIdx + 2) : []
  const chosen = choices.find((c) => c.id === picked) ?? advice?.club
  const yardsRounded = yards !== undefined ? Math.round(yards) : undefined
  // A plays-like that changes nothing isn't worth showing.
  const showPl = pl && !makesNoDifference(pl) ? pl : undefined
  // The club is picked for this: plays-like when known, else the straight distance.
  const pickYards = pl ? pl.playsLike : yardsRounded
  const aim = showPl ? aimText(showPl, units) : undefined
  const where = target ? 'your target' : 'the middle'
  const missingParts = [missing.wind && 'wind', missing.elevation && 'slope', missing.temperature && 'temperature'].filter(Boolean) as string[]

  let why = ''
  if (!loc.fix) why = 'Waiting for GPS.'
  else if (!good) why = 'GPS is weak, so the caddy is holding off until your position is sure.'
  else if (farAway) why = `You're ${player && middle ? `${awayText(player, middle, units).replace(' away', '')} ` : ''}away from this hole. Walk to your ball and the caddy will pick a club.`
  else if (!middle && !target) why = 'Map this green on the Hole tab, or tap a target, and the caddy will pick a club.'
  else if (advice) {
    const tips: string[] = []
    if (aim && advice.kind !== 'putt' && advice.kind !== 'pitch') tips.push(`${aim}.`)
    if (advice.kind === 'putt') tips.push("You're right by the green. Putt if it's smooth, chip if there's fringe in the way.")
    else if (advice.kind === 'pitch') tips.push(`A soft pitch with your ${advice.club?.name}.`)
    else if (advice.kind === 'layup') tips.push(`It's ${d(yards ?? 0)} to ${where}, more than your longest club. Lay up with your ${advice.club?.name} to a spot you like.`)
    else if (advice.kind === 'driver') tips.push('Driver off the tee. Tap the map to see a club for a lay-up spot instead.')
    else if (advice.kind === 'between' && advice.alternative)
      tips.push(
        clubUp
          ? `Between your ${advice.alternative.name} and ${advice.club?.name}. Into the wind, take the ${advice.club?.name} and swing easy.`
          : `Between your ${advice.club?.name} and ${advice.alternative.name}. ${advice.club?.name} is closer.`,
      )
    else tips.push(`Your ${advice.club?.name} carries ${d(advice.club?.carry ?? 0)}.`)
    if (clubInWind) {
      const c = clubInWind
      tips.push(`${c.carries < c.club.carry ? 'Into' : 'With'} this wind your ${c.club.name} carries about ${d(c.carries)}, not ${d(c.club.carry)}.`)
    }
    if (showPl?.gustPlaysLike) tips.push(`In the gusts it plays up to ${d(showPl.gustPlaysLike)}: keep it low and wait for a lull.`)
    if (showPl?.strongWind) tips.push('Strong wind: these numbers are rough. Take at least one more club and hit it low.')
    why = tips.join(' ')
  }

  const settingsOff = !data.settings.useWind && !data.settings.useElevation && !data.settings.useTemperature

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
            <span className="label">{showPl ? 'Plays like' : target ? 'To target' : 'To middle'}</span>
            <span className="hero-yards">{pickYards !== undefined && good && !farAway ? inUnits(showPl ? pickYards : (yardsRounded ?? 0), units) : '–'}</span>
            {showPl && good && !farAway && yardsRounded !== undefined && (
              <span className="hero-sub">{d(yardsRounded)} {target ? 'to target' : 'to middle'}</span>
            )}
          </div>
        </div>
        {why && <p className="body">{why}</p>}
        {good && missingParts.length > 0 && (
          <div className="hero-warn">
            <span>No {missingParts.join(' or ')} data, so it isn't counted.</span>
            {missing.wind && <button className="text-btn strong" onClick={refreshWeather}>Retry</button>}
          </div>
        )}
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
              {chosen.name} carries {d(chosen.carry)}:{' '}
              {chosen.carry === pickYards
                ? 'right on'
                : chosen.carry > pickYards
                  ? `${d(chosen.carry - pickYards)} past`
                  : `${d(pickYards - chosen.carry)} short of`}
              {pl ? ' the plays-like distance.' : ' the distance.'}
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

      {showPl && good && <PlaysLikeMath pl={showPl} units={units} target={Boolean(target)} missing={missing} retry={refreshWeather} />}

      {!settingsOff && weatherStatus === 'error' && (
        <div className="group">
          <button className="row-item link" onClick={refreshWeather}>
            <span>{weather ? `Couldn't refresh the weather. Using the reading from ${clock(weather.at)}.` : "Couldn't get the weather."}</span>
            <b className="accent">Retry</b>
          </button>
        </div>
      )}
      {settingsOff ? (
        <p className="footnote">
          Wind, slope and temperature are switched off.{' '}
          <button className="inline-link" onClick={onCourses}>Turn them on in Settings</button>
        </p>
      ) : (
        <p className="footnote">
          Club picks use the carry distances in your bag. Plays-like is an estimate: wind and temperature
          from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, ground height
          from USGS, the rules of thumb caddies use.{weather ? ` Weather as of ${clock(weather.at)}.` : ''} Forecast
          wind can differ under the trees, so check the treetops and the flag too.
        </p>
      )}
    </div>
  )
}

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** Shows the sum behind the plays-like number, one line per adjustment that changes something. */
function PlaysLikeMath({ pl, units, target, missing, retry }: {
  pl: PlaysLike
  units: Units
  target: boolean
  missing: { wind: boolean; elevation: boolean; temperature: boolean }
  retry: () => void
}) {
  const u = unitShort(units)
  const wind = describeWind(pl)
  // Each part in the user's units. Rounded separately, so in meters the
  // total is worked out from the parts to keep the sum honest.
  const base = inUnits(pl.yards, units)
  const parts = {
    wind: pl.wind !== undefined ? inUnits(pl.wind, units) : undefined,
    elevation: pl.elevation !== undefined ? inUnits(pl.elevation, units) : undefined,
    temperature: pl.temperature !== undefined ? inUnits(pl.temperature, units) : undefined,
  }
  const total = base + (parts.wind ?? 0) + (parts.elevation ?? 0) + (parts.temperature ?? 0)
  const signed = (n: number) => (n === 0 ? '±0' : `${n > 0 ? '+' : '−'}${Math.abs(n)}`)
  const showWind = parts.wind !== undefined && (parts.wind !== 0 || (pl.driftYards ?? 0) >= 3)
  return (
    <>
      <span className="group-label">Plays like</span>
      <div className="group">
        <div className="row-item"><span>{target ? 'To target' : 'To middle'}</span><b>{base} {u}</b></div>
        {showWind && (
          <div className="row-item">
            <span className="stack"><span>Wind</span><span className="detail">{wind}</span></span>
            <b>{signed(parts.wind!)}</b>
          </div>
        )}
        {missing.wind && (
          <button className="row-item link" onClick={retry}><span>Wind</span><span className="secondary">Not available · <b className="accent">Retry</b></span></button>
        )}
        {parts.elevation !== undefined && pl.riseFt !== undefined && parts.elevation !== 0 && (
          <div className="row-item">
            <span className="stack">
              <span>{pl.riseFt > 0 ? 'Uphill' : 'Downhill'}</span>
              <span className="detail">{Math.abs(pl.riseFt)} ft {pl.riseFt > 0 ? 'up' : 'down'} to {target ? 'the target' : 'the green'}</span>
            </span>
            <b>{signed(parts.elevation)}</b>
          </div>
        )}
        {parts.elevation === 0 && <div className="row-item"><span>About level</span><b>±0</b></div>}
        {missing.elevation && <div className="row-item"><span>Slope</span><span className="secondary">Not available</span></div>}
        {parts.temperature !== undefined && pl.tempF !== undefined && parts.temperature !== 0 && (
          <div className="row-item">
            <span className="stack"><span>Temperature</span><span className="detail">{pl.tempF}°F, {pl.tempF < 70 ? 'heavier' : 'lighter'} air</span></span>
            <b>{signed(parts.temperature)}</b>
          </div>
        )}
        <div className="row-item"><span><b>Plays like</b></span><b className="accent">{total} {u}</b></div>
      </div>
      <p className="footnote">
        Headwind adds about 1% per mph, tailwind takes off about half that. Every 3 ft up adds a yard.
        Each 10°F under 70 adds about 1%.
      </p>
    </>
  )
}
