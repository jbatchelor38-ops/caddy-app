import type { ClubAdvice } from '../domain/bag'
import type { ShotPlan } from '../domain/strategy'
import type { Units } from '../domain/types'
import { sentences } from '../state/askLive'
import type { LiveHole } from '../state/askLive'
import { inUnits, planSentence, unitShort } from './format'

/**
 * What the caddy says as you tap At My Ball: the distance, then the shot, then
 * where to aim. Short, because you're about to swing; the Caddy tab has the
 * rest. In Tournament Mode it's the measured distance and nothing else.
 */
export function ballCall(live: LiveHole, { plan, kind, units, spot, brief, after }: {
  plan?: ShotPlan
  kind?: ClubAdvice['kind']
  units: Units
  spot: 'middle' | 'front' | 'back'
  /** "Just the Club": the distance and the club only. */
  brief?: boolean
  /** The caddy's own few words to finish on. */
  after?: string
}): string {
  if (live.blocked) return ''
  const d = (y: number) => `${inUnits(y, units)} ${unitShort(units)}`
  const own = live.target ? live.to.target : undefined
  const yards = own ?? live.to[spot]
  const { call } = live
  const plays = !live.tournament && live.playsLike !== undefined ? `, plays like ${d(live.playsLike)}` : ''
  const far = yards === undefined ? '' : `${d(yards)} to ${own !== undefined ? 'your target' : `the ${spot}`}${plays}.`
  if (live.tournament || !call) return far
  const said = [far, `${call.play.charAt(0).toUpperCase()}${call.play.slice(1)}.`]
  if (!brief) {
    // How far it lands can wait. Where to aim, and trouble to know about, can't.
    if (plan) said.push(...sentences(planSentence(plan, units, spot)).filter((s) => /^(Aim|Favor) /.test(s)), plan.warning ?? '')
    else if (kind !== 'putt' && kind !== 'pitch') said.push(sentences(call.why)[0] ?? '')
    said.push(after ?? '')
  }
  return said.filter(Boolean).join(' ')
}
