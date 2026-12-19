import { displayDistance } from '../geo/geo'
import type { Shot, Units } from '../domain/types'
import { setShotExcluded } from '../state/game'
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
  const off = Boolean(shot.excluded)
  return (
    <div className="pending-shot last-shot">
      <span className="small" aria-live="polite">
        {off ? `Mishit: your ${shot.clubName} (${n}) won't count toward its distance.` : `Your ${shot.clubName} went ${n}.`}
      </span>
      <button className="btn-small" onClick={() => update((d) => setShotExcluded(d, shot.id, !off))}>
        {off ? 'Count It' : 'Mishit'}
      </button>
    </div>
  )
}
