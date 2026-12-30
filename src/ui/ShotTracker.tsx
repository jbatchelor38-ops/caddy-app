import { useState } from 'react'
import type { ReactNode } from 'react'
import type { Club, Hole, LngLat, Round } from '../domain/types'
import { displayDistance, yardsBetween } from '../geo/geo'
import { tap } from '../platform/haptics'
import { atMyBall, firstOnHole as noShotYet, lastFinished, pendingShot, realAim, setShotClub, shotStart, tappedAt, TRACK_MIN_YARDS, undoBallPress } from '../state/game'
import type { BallPress, BallSpot } from '../state/game'
import { onGreen } from '../domain/green'
import { caddyName, yourCaddy } from '../domain/persona'
import { useNextShot } from '../state/nextShot'
import { useStore } from '../state/store'
import { BallIcon, MicIcon } from './icons'
import { LastShot } from './LastShot'
import { unitShort } from './format'

/**
 * One-tap shot tracking. Tap At My Ball when you get to your ball and set
 * up: the shot you walked after ends here, and the next one starts here
 * with the caddy's club (change it if you hit another). The mic beside it
 * talks to the caddy: a score, a question or a note.
 */
export function useShotTracker(props: {
  round: Round
  /** Hole in the round, from 0. */
  idx: number
  player?: LngLat
  /** GPS is good and real (not a practice spot). */
  gpsOk: boolean
  practice: boolean
  /** The hole's mapped tee is where a tee shot starts, even with the phone in the cart. */
  view: Pick<Hole, 'tee' | 'green'>
  middle?: LngLat
  target?: LngLat
  club?: Club
  playsLike?: number
  onTee: boolean
  /** Miles from the hole: nothing to track. */
  farAway: boolean
  /** Its lie, and how sure GPS is, kept with the shot. */
  ball?: BallSpot
  /** Tournament Mode: no club is offered, so picking yours is what starts the shot. */
  pickClub?: boolean
  onTalk: () => void
  /** Shown first in the row (the score). */
  lead?: ReactNode
}): { status: ReactNode; row: ReactNode } {
  const { data, update } = useStore()
  const { round, idx, player, gpsOk, middle, target } = props
  const units = data.settings.units
  const hole = idx + 1
  const [press, setPress] = useState<(Omit<BallPress, 'data'> & { hole: number; roundId: string })>()
  const pending = pendingShot(data, round, hole)
  const finished = pending ? undefined : lastFinished(data, round, hole)
  const toGreen = player && middle ? yardsBetween(player, middle) : undefined
  // Chips count as shots too, so tracking only stops on the green itself.
  const onIt = Boolean(player && onGreen(props.view.green, player))
  const short = toGreen !== undefined && toGreen < TRACK_MIN_YARDS
  const stillHere = Boolean(pending && player && yardsBetween(tappedAt(pending), player) < 5)
  const firstOnHole = noShotYet(data, round, hole)
  const myPress = press && press.hole === hole && press.roundId === round.id ? press : undefined
  const clubs = data.bag.filter((c) => c.enabled)
  const u = unitShort(units)

  // Nothing left to track on the green: just the caddy.
  const showBall = !props.farAway && !(onIt && !pending)
  const label = onIt ? 'On the Green' : props.onTee && firstOnHole ? 'Tee Off' : 'At My Ball'
  // By the green the caddy may say "putter or chip" and name no club: a chip, until you change it.
  const chipClub = short && !props.pickClub ? clubs.filter((c) => c.carry > 0).sort((a, b) => a.carry - b.carry)[0] : undefined
  const inHand = props.club ?? chipClub

  const onPress = useNextShot(round, hole, props.view, (mine: Club | undefined) => {
    const club = mine ?? inHand
    if (!player || !gpsOk) return
    const start = shotStart(data, round, hole, player, props.view, props.onTee, props.ball?.error)
    const res = atMyBall(data, round, {
      hole,
      ...props.ball,
      error: start.error,
      here: start.from,
      phone: start.phone,
      club,
      ...realAim({ from: start.from, phone: player, club, target, middle, playsLike: props.playsLike }, yardsBetween),
      startNew: !onIt,
      part: short,
    }, yardsBetween)
    if (!res.started && !res.finished) return
    tap(14)
    update(() => res.data)
    setPress({ started: res.started, finished: res.finished, hole, roundId: round.id })
  })

  const undo = () => {
    if (!myPress) return
    update((d) => undoBallPress(d, myPress))
    setPress(undefined)
  }

  const clubPicker = pending && (
    <select
      className="club-pick"
      aria-label="Club for this shot"
      value={clubs.find((c) => c.id === pending.clubId)?.id ?? ''}
      onChange={(e) => {
        const c = clubs.find((x) => x.id === e.target.value)
        if (c) update((d) => setShotClub(d, pending.id, c, Boolean(target)))
      }}
    >
      {!clubs.some((c) => c.id === pending.clubId) && <option value="">{pending.clubName}</option>}
      {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  )

  let status: ReactNode = null
  if (pending) {
    status = (
      <div className="track-pill glass" aria-live="polite">
        <span>{stillHere ? 'Hitting' : 'Tracking'}</span>
        {clubPicker}
        {!stillHere && player && gpsOk ? <span className="secondary">{displayDistance(pending.from, player, units)} {u}</span> : null}
        {myPress?.started === pending.id && <button className="text-btn strong" onClick={undo}>Undo</button>}
      </div>
    )
  } else if (finished) {
    status = (
      <div className="track-pill glass last">
        <LastShot shot={finished} units={units} />
        {myPress?.finished === finished.id && <button className="text-btn strong" onClick={undo}>Undo</button>}
      </div>
    )
  }

  // Finished one, or none yet: say what you're hitting next.
  if (props.pickClub && !pending && showBall && player && gpsOk) {
    status = (
      <>
        {status}
        <div className="track-pill glass">
          <span>{firstOnHole ? 'Track this shot' : 'Next shot'}</span>
          <select className="club-pick" aria-label="Your club, to start tracking this shot" value="" onChange={(e) => { const c = clubs.find((x) => x.id === e.target.value); if (c) onPress(c) }}>
            <option value="" disabled>Choose Club</option>
            {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </>
    )
  }

  const row = (
    <div className="track-row">
      {props.lead}
      {showBall && (
        <button
          className="btn-filled ball-btn"
          disabled={!gpsOk || !player || stillHere || (!inHand && !pending)}
          onClick={() => onPress(undefined)}
        >
          <BallIcon size={20} />
          {!gpsOk || !player ? (props.practice ? 'Needs GPS' : 'No GPS') : label}
        </button>
      )}
      <button
        className={showBall ? 'mic-btn' : 'btn-tinted mic-wide'}
        onClick={props.onTalk}
        aria-label={showBall ? `Talk to ${yourCaddy(data.settings)}: a score, a question or a note` : undefined}
      >
        <MicIcon size={22} />{!showBall && ` Talk to ${caddyName(data.settings)}`}
      </button>
    </div>
  )
  return { status, row }
}
