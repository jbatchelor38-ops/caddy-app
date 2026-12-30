import { isPutter } from '../domain/bag'
import { displayDistance, yardsBetween } from '../geo/geo'
import type { Shot, Units } from '../domain/types'
import { setShotUse, shotUse, TRACK_MIN_YARDS } from '../state/game'
import { useStore } from '../state/store'
import { unitShort } from './format'

/**
 * Your last finished shot on this hole, with a Mishit button so a chunk or a
 * top never counts toward the club's distance.
 */
export function LastShot({ shot, units }: { shot: Shot; units: Units }) {
  const { update } = useStore()
  if (!shot.to) return null
  const n = `${displayDistance(shot.from, shot.to, units)} ${unitShort(units)}`
  const off = shotUse(shot) === 'mishit'
  // A chip never sets a club's distance, so "it wasn't a mishit" puts it back as the short shot it was.
  const fine = yardsBetween(shot.from, shot.to) < TRACK_MIN_YARDS ? 'part' : 'clean'
  return (
    <div className="pending-shot last-shot">
      <span className="small" aria-live="polite">
        {off ? `Mishit: your ${shot.clubName} (${n}) won't count toward its distance.` : `Your ${shot.clubName} went ${n}.`}
      </span>
      {!isPutter({ name: shot.clubName }) && <button className="btn-small" onClick={() => update((d) => setShotUse(d, shot.id, off ? fine : 'mishit'))}>
        {off ? (fine === 'part' ? 'Not a Mishit' : 'Count It') : 'Mishit'}
      </button>}
    </div>
  )
}
