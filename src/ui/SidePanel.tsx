import { describeWind, makesNoDifference } from '../domain/playsLike'
import type { Weather } from '../domain/playsLike'
import { hazardsInPlay } from '../domain/strategy'
import type { LngLat, Units } from '../domain/types'
import { greenSpot, yardsBetween } from '../geo/geo'
import type { holeView } from '../state/round'
import type { useCaddy } from '../state/useCaddy'
import { displayYards, inUnits, planSentence } from './format'
import { HazardList } from './HazardList'
import { ChevronRight, WindArrow } from './icons'
import { PlayOptions } from './PlayOptions'

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
const compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8]

export interface ConditionsInfo {
  /** Undefined while there's no fresh reading; `off` when the wind isn't counted. */
  weather?: Weather
  off: boolean
  /** Which way the map faces, so the arrow points the way the ball gets pushed. */
  mapBearing: number
  gps?: { good: boolean; within: number }
  ageMin: number
  units: Units
}

/** Wind and GPS at a glance, always on the Hole screen. */
export function ConditionsPill({ info }: { info: ConditionsInfo }) {
  const { weather, off, gps, ageMin, units } = info
  const wind = off ? undefined : weather ? `${Math.round(weather.windMph)} mph` : 'No wind reading'
  const spoken = [
    weather && !off ? `Wind ${Math.round(weather.windMph)} miles an hour from the ${compass(weather.windFromDeg)}${ageMin >= 15 ? `, ${ageMin} minutes old` : ''}` : wind,
    gps ? `GPS within ${inUnits(gps.within, units)} ${units}` : '',
  ].filter(Boolean).join('. ')
  if (!wind && !gps) return null
  return (
    <span className="pill cond" role="img" aria-label={spoken}>
      {weather && !off && <WindArrow deg={weather.windFromDeg + 180 - info.mapBearing} />}
      {wind && <span>{wind}{weather && !off && ageMin >= 15 ? ` · ${ageMin} min old` : ''}</span>}
      {gps && <span className="gps"><i className={gps.good ? 'gps-dot' : 'gps-dot weak'} aria-hidden="true" />{`GPS \u00b1${inUnits(gps.within, units)} ${units === 'yards' ? 'yd' : 'm'}`}</span>}
    </span>
  )
}

/**
 * The split screen only: the caddy's plan, the wind and the trouble, between
 * the hole card and the score. Away from the hole, it reads from the tee.
 */
export function SidePanel({ caddy, view, player, info, onCaddy }: {
  caddy: ReturnType<typeof useCaddy>
  view: ReturnType<typeof holeView>
  player?: LngLat
  info: ConditionsInfo
  onCaddy: () => void
}) {
  const { units, weather } = info
  const { advice, playsLike: pl, plan, hazards, farAway, yards } = caddy
  const d = (y: number) => displayYards(y, units)
  const middle = view.hole.green.middle ?? view.hole.green.front ?? view.hole.green.back
  const relative = pl && describeWind(pl)
  const gust = weather?.gustMph && weather.gustMph >= weather.windMph + 5 ? `, gusts ${Math.round(weather.gustMph)}` : ''
  const real = pl && !makesNoDifference(pl) ? pl : undefined
  // Not standing on the hole: what it looks like from the tee.
  const tee = view.hole.tee
  const fromTee = !player || farAway ? tee : undefined
  const teeReads = fromTee && middle ? hazardsInPlay(view.hole.hazards, fromTee, middle) : []
  return (
    <aside className="side-panel" aria-label={fromTee ? 'This hole' : 'This shot'}>
      <div className="group">
        {fromTee && middle && (
          <div className="row-item">
            <span>Tee to {greenSpot(view.hole.green)}</span>
            <span className="side-value"><b>{d(yardsBetween(fromTee, middle))}</b></span>
          </div>
        )}
        {!info.off && (
          <div className="row-item">
            <span>Wind</span>
            <span className="side-value">{relative ?? (weather ? `${Math.round(weather.windMph)} mph from the ${compass(weather.windFromDeg)}${gust}` : 'No reading')}</span>
          </div>
        )}
        {real && yards !== undefined && (
          <div className="row-item">
            <span>Plays like</span>
            <span className="side-value"><b>{d(real.playsLike)}</b>, not {d(yards)}</span>
          </div>
        )}
      </div>
      {plan ? <p className="side-plan">{planSentence(plan, units, greenSpot(view.hole.green))}{plan.warning ? ` ${plan.warning}` : ''}</p>
        : !advice || farAway ? <p className="side-plan secondary">{farAway ? 'You\u2019re not on this hole yet. The plan shows up once you\u2019re within reach of the green.' : 'The plan shows up once GPS is sure where you are.'}</p>
        : null}
      {advice && !farAway && middle && player && <PlayOptions caddy={caddy} d={d} toGreen={yardsBetween(player, middle)} />}
      <HazardList hazards={fromTee ? teeReads : hazards} units={units} title={fromTee ? 'Trouble from the tee' : undefined} />
      <button type="button" className="btn-tinted" onClick={onCaddy}>Open Caddy <ChevronRight size={16} /></button>
    </aside>
  )
}
