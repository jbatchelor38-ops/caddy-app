import { describeWind, makesNoDifference } from '../domain/playsLike'
import type { Weather } from '../domain/playsLike'
import type { LngLat, Units } from '../domain/types'
import { greenSpot, yardsBetween } from '../geo/geo'
import type { holeView } from '../state/round'
import type { useCaddy } from '../state/useCaddy'
import { displayYards, inUnits, planSentence } from './format'
import { HazardList } from './HazardList'
import { ChevronRight, CloseIcon, WindArrow } from './icons'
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

/**
 * Wind and GPS at a glance, always on the map. On the unfolded screen it
 * also opens the panel with the rest of the shot.
 */
export function ConditionsPill({ info, open, onToggle }: { info: ConditionsInfo; open: boolean; onToggle?: () => void }) {
  const { weather, off, gps, ageMin, units } = info
  const wind = off ? undefined : weather ? `${Math.round(weather.windMph)} mph` : 'No wind reading'
  const spoken = [
    weather && !off ? `Wind ${Math.round(weather.windMph)} miles an hour from the ${compass(weather.windFromDeg)}${ageMin >= 15 ? `, ${ageMin} minutes old` : ''}` : wind,
    gps ? `GPS within ${inUnits(gps.within, units)} ${units}` : '',
  ].filter(Boolean).join('. ')
  if (!wind && !gps) return null
  const inside = (
    <>
      {weather && !off && <WindArrow deg={weather.windFromDeg + 180 - info.mapBearing} />}
      {wind && <span>{wind}{weather && !off && ageMin >= 15 ? ` · ${ageMin} min old` : ''}</span>}
      {gps && <span className="gps"><i className={gps.good ? 'gps-dot' : 'gps-dot weak'} aria-hidden="true" />{`GPS \u00b1${inUnits(gps.within, units)} ${units === 'yards' ? 'yd' : 'm'}`}</span>}
    </>
  )
  return (
    <>
      <span className={onToggle ? 'pill cond cond-plain' : 'pill cond'} role="img" aria-label={spoken}>{inside}</span>
      {onToggle && <button type="button" className="pill cond cond-open" aria-expanded={open} aria-label={`${spoken}. ${open ? 'Hide' : 'Show'} shot details`} onClick={onToggle}>
        {inside}
        {open ? <CloseIcon size={14} /> : <ChevronRight size={16} />}
      </button>}
    </>
  )
}

/** Unfolded only: the caddy's plan, the wind and the trouble in a column beside the map. */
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
  return (
    <aside className="side-panel glass" aria-label="This shot">
      <div className="group">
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
      <HazardList hazards={hazards} units={units} />
      <button type="button" className="btn-tinted" onClick={onCaddy}>Open Caddy <ChevronRight size={16} /></button>
    </aside>
  )
}
