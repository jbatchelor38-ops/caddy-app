import { useState } from 'react'
import type { ReactNode } from 'react'
import type { Club, LngLat, Round } from '../domain/types'
import { displayDistance, yardsBetween } from '../geo/geo'
import { tap } from '../platform/haptics'
import { atMyBall, lastFinished, pendingShot, setShotClub, TRACK_MIN_YARDS, undoBallPress } from '../state/game'
import type { BallPress } from '../state/game'
import { useStore } from '../state/store'
import { BallIcon, MicIcon } from './icons'
import { LastShot } from './LastShot'
import { unitShort } from './format'

/**
 * One-tap shot tracking. Tap At My Ball when you get to your ball and set
 * up: the shot you walked after ends here, and the next one starts here
 * with the caddy's club (change it if you hit another). The mic beside it
 * records a voice note for the Caddy Log.
 */
export function ShotTracker(props: {
  round: Round
  /** Hole in the round, from 0. */
  idx: number
  player?: LngLat
  /** GPS is good and real (not a practice spot). */
  gpsOk: boolean
  practice: boolean
  middle?: LngLat
  target?: LngLat
  club?: Club
  playsLike?: number
  onTee: boolean
  onVoice: () => void
}) {
  const { data, update } = useStore()
  const { round, idx, player, gpsOk, middle, target, club } = props
  const units = data.settings.units
  const hole = idx + 1
  const [press, setPress] = useState<(Omit<BallPress, 'data'> & { hole: number; roundId: string })>()
  const pending = pendingShot(data, round, hole)
  const finished = pending ? undefined : lastFinished(data, round, hole)
  const toGreen = player && middle ? yardsBetween(player, middle) : undefined
  const nearGreen = toGreen !== undefined && toGreen < TRACK_MIN_YARDS
  const stillHere = Boolean(pending && player && yardsBetween(pending.from, player) < 5)
  const firstOnHole = !data.shots.some((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole)
  const anyThisRound = data.shots.some((s) => s.roundId === round.id && s.source === 'app')
  const myPress = press && press.hole === hole && press.roundId === round.id ? press : undefined
  const clubs = data.bag.filter((c) => c.enabled)
  const u = unitShort(units)

  // Nothing left to track by the green: just the voice note.
  const showBall = !(nearGreen && !pending)
  const label = props.onTee && firstOnHole ? 'Tee Off' : 'At My Ball'

  const onPress = () => {
    if (!player || !gpsOk) return
    // Only record an aim the shot was really played at: a spot you tapped,
    // or the green when this club can reach it.
    const aimAt = target ?? middle
    const aimYards = aimAt ? yardsBetween(player, aimAt) : undefined
    const realAim = Boolean(club && aimAt && aimYards !== undefined && (target || Math.abs(aimYards - club.carry) <= club.carry * 0.15))
    const res = atMyBall(data, round, {
      hole,
      here: player,
      club,
      ...(realAim ? { aim: aimAt, aimYards, playsLike: props.playsLike } : {}),
      startNew: !nearGreen,
    }, yardsBetween)
    if (!res.started && !res.finished) return
    tap(14)
    update(() => res.data)
    setPress({ started: res.started, finished: res.finished, hole, roundId: round.id })
  }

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
      <div className="track-status" aria-live="polite">
        <span className="small">
          {stillHere ? 'Hitting your ' : 'Tracking your '}{clubPicker}
          {!stillHere && player && gpsOk ? <span className="secondary"> · {displayDistance(pending.from, player, units)} {u} so far</span> : null}
        </span>
        {myPress?.started === pending.id && <button className="text-btn strong" onClick={undo}>Undo</button>}
      </div>
    )
  } else if (finished) {
    status = (
      <div className="track-status-wrap">
        <LastShot shot={finished} units={units} />
        {myPress?.finished === finished.id && <button className="text-btn strong" onClick={undo}>Undo</button>}
      </div>
    )
  }

  return (
    <div className="tracker">
      {status}
      <div className="track-row">
        {showBall && (
          <button
            className="btn-filled ball-btn"
            disabled={!gpsOk || !player || stillHere || (!club && !pending)}
            onClick={onPress}
          >
            <BallIcon size={20} />
            {!gpsOk || !player ? (props.practice ? 'Needs Real GPS' : 'Waiting for GPS') : label}
          </button>
        )}
        <button
          className={showBall ? 'mic-btn' : 'btn-tinted mic-wide'}
          onClick={props.onVoice}
          aria-label={showBall ? 'Voice note for the Caddy Log' : undefined}
        >
          <MicIcon size={22} />{!showBall && ' Voice Note'}
        </button>
      </div>
      {!anyThisRound && showBall && gpsOk && (
        <p className="footnote">Tap {label} when you're at your ball, before you hit. The caddy measures every shot from there.</p>
      )}
    </div>
  )
}
