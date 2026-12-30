import type { BallLie, LngLat, Round, Shot, Stance } from '../domain/types'
import { yardsBetween } from '../geo/geo'
import type { AppData } from './data'
import { pendingShot, setShotLie, tappedAt } from './game'
import type { BallPick } from './live'

/** Farther than this from where you picked it, you're at another ball. */
const SAME_BALL_YARDS = 20
/** Still standing over the shot you just logged. */
const OVER_BALL_YARDS = 8

export interface Ball {
  lie?: BallLie
  stance?: Stance
  /** You said so, rather than the caddy seeing you're on the tee. */
  picked: boolean
  /** The shot already logged from this spot, whose lie this is. */
  shot?: Shot
}

export const ballKey = (round: Round, idx: number) => `${round.id}:${idx}`

/**
 * The lie of the ball you're at. Once the shot is logged it belongs to the
 * shot. Before that it's what you picked, which ends when you hit a shot or
 * move on, so the last ball's deep rough never follows you to the next one.
 */
export function ballSpot(d: AppData, round: Round | undefined, idx: number, player: LngLat | undefined, pick: BallPick | undefined, onTee: boolean): Ball {
  if (!round) return { picked: false }
  const p = pendingShot(d, round, idx + 1)
  if (p && player && yardsBetween(tappedAt(p), player) <= OVER_BALL_YARDS) return { lie: p.lie, stance: p.stance, picked: Boolean(p.lie || p.stance), shot: p }
  const last = d.shots.reduce((m, s) => (s.source === 'app' && s.roundId === round.id && s.at > m ? s.at : m), 0)
  const mine =
    pick && pick.key === ballKey(round, idx) && pick.setAt > last && (!pick.at || !player || yardsBetween(pick.at, player) <= SAME_BALL_YARDS) ? pick : undefined
  const lie = mine?.lie ?? (onTee ? 'tee' : undefined)
  return { ...(lie ? { lie } : {}), ...(mine?.stance ? { stance: mine.stance } : {}), picked: Boolean(mine) }
}

/** Puts a picked lie on the shot already logged from here. */
export const relie = (d: AppData, shot: Shot, lie: BallLie | undefined, stance: Stance | undefined) => setShotLie(d, shot.id, lie, stance)
