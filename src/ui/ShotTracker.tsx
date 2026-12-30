import { useEffect, useRef, useState } from 'react'
import { chipClub, isPutter, putterOf, withPutter } from '../domain/bag'
import type { ReactNode } from 'react'
import type { Club, Hole, LngLat, Round } from '../domain/types'
import { displayDistance, yardsBetween } from '../geo/geo'
import { tap } from '../platform/haptics'
import { addTeeShot, atMyBall, firstOnHole as noShotYet, lastFinished, missedTeeShot, pendingShot, realAim, removeShot, setShotClub, shotStart, tappedAt, TRACK_MIN_YARDS, undoBallPress } from '../state/game'
import type { BallPress, BallSpot } from '../state/game'
import { canPutt, onGreen } from '../domain/green'
import { caddyName, yourCaddy } from '../domain/persona'
import { useNextShot } from '../state/nextShot'
import { useStore } from '../state/store'
import { BallIcon, CloseIcon, MicIcon, SpeakerIcon, StopIcon } from './icons'
import { LastShot } from './LastShot'
import { unitShort } from './format'
import { useBallCall } from './useBallCall'

/**
 * One-tap shot tracking. Tap At My Ball when you get to your ball and set
 * up: the shot you walked after ends here, and the next one starts here
 * with the caddy's club (change it if you hit another), and the caddy says
 * the distance and the shot out loud. The mic beside it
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
  view: Pick<Hole, 'tee' | 'green' | 'par'>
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
  /** What the caddy says at your ball. */
  sayShot: () => string
  /** The numbers are about to change, so the caddy waits a moment before talking. */
  settling: boolean
  /** The microphone's sheet is open, so the voice isn't opened ahead of time. */
  talking: boolean
  onTalk: () => void
  /** Shown first in the row (the score). */
  lead?: ReactNode
}): { status: ReactNode; row: ReactNode } {
  const { data, update } = useStore()
  const { round, idx, player, gpsOk, middle, target } = props
  const units = data.settings.units
  const hole = idx + 1
  const [press, setPress] = useState<(Omit<BallPress, 'data'> & { hole: number; roundId: string })>()
  const [teePick, setTeePick] = useState<{ key: string; club: string }>()
  const [teeAdded, setTeeAdded] = useState<{ key: string; id: string }>()
  const [noTee, setNoTee] = useState<string>()
  const pending = pendingShot(data, round, hole)
  const finished = pending ? undefined : lastFinished(data, round, hole)
  const toGreen = player && middle ? yardsBetween(player, middle) : undefined
  // Chips count as shots too, so tracking only stops on the green itself.
  const onIt = Boolean(player && onGreen(props.view.green, player))
  const short = toGreen !== undefined && toGreen < TRACK_MIN_YARDS
  const stillHere = Boolean(pending && player && yardsBetween(tappedAt(pending), player) < 5)
  const firstOnHole = noShotYet(data, round, hole)
  const myPress = press && press.hole === hole && press.roundId === round.id ? press : undefined
  const bagClubs = data.bag.filter((c) => c.enabled)
  // Near the green the putter is always there to pick, in the bag or not.
  const clubs = short || pending?.partial ? withPutter(bagClubs, data.bag) : bagClubs
  const u = unitShort(units)

  // Nothing left to track on the green: just the caddy.
  const showBall = !props.farAway && !(onIt && !pending)
  const label = onIt ? 'On the Green' : props.onTee && firstOnHole ? 'Tee Off' : 'At My Ball'
  // By the green the caddy may say "putter or chip" and name no club: a chip, until you change it.
  const inHand = props.club ?? (short && !props.pickClub ? chipClub(data.bag) : undefined)

  // The newest club, for a call that changed while the slope came in. Kept ahead of the voice, which reads it.
  const clubNow = useRef(inHand)
  useEffect(() => {
    clubNow.current = inHand
  })
  const canTap = Boolean(gpsOk && player && !stillHere && (inHand || pending))
  const voice = useBallCall({ words: props.sayShot, settling: props.settling, canTap: showBall && canTap && !props.talking, place: `${round.id}:${hole}` })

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
    // On the green there's no shot to call. In Tournament Mode the tap already said the distance, before you picked the club.
    if (onIt || (mine && !res.finished && !firstOnHole)) return
    const { started } = res
    voice.say(() => {
      const next = clubNow.current
      if (!started || mine || !next || next.id === club?.id) return
      // The shot is logged with the club you hear, unless you've already picked another.
      update((d) => (d.shots.some((s) => s.id === started && s.clubId === club?.id) ? setShotClub(d, started, next, Boolean(target)) : d))
    })
  })

  const undo = () => {
    if (!myPress) return
    voice.stop()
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

  /** Stops the caddy talking, or says it again. */
  const sayAgain = voice.on && !onIt && (
    <button type="button" className="circle" onClick={() => (voice.talking ? voice.stop() : voice.say())} aria-label={voice.talking ? 'Stop talking' : 'Say the shot again'}>
      {voice.talking ? <StopIcon /> : <SpeakerIcon />}
    </button>
  )
  // From the fringe it's often the putter: one tap, not a trip through the menu.
  const putter = putterOf(data.bag)
  const puttInstead = pending && !isPutter({ name: pending.clubName }) && canPutt(props.view.green, pending.from, pending.lie) && (
    <button className="btn-small putt-instead" onClick={() => { tap(); update((d) => setShotClub(d, pending.id, putter, Boolean(target))) }}>Use Putter</button>
  )

  let status: ReactNode = null
  if (pending) {
    status = (
      <div className="track-pill glass wraps" aria-live="polite">
        <span>{stillHere ? 'Hitting' : 'Tracking'}</span>
        {clubPicker}
        {puttInstead}
        {!stillHere && player && gpsOk ? <span className="secondary">{displayDistance(pending.from, player, units)} {u}</span> : null}
        {myPress?.started === pending.id && <button className="text-btn strong" onClick={undo}>Undo</button>}
        {stillHere && sayAgain}
      </div>
    )
  } else if (finished) {
    status = (
      <div className="track-pill glass last">
        <LastShot shot={finished} units={units} />
        {myPress?.finished === finished.id && <><button className="text-btn strong" onClick={undo}>Undo</button>{sayAgain}</>}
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

  // The drive was never tapped in: both its ends are known, so it's one tap to add.
  const teeShot = missedTeeShot(data, round, hole, props.view)
  const key = `${round.id}:${hole}`
  const teeClub = clubs.find((c) => c.id === teePick?.club && teePick.key === key) ?? teeShot?.club
  const added = teeAdded?.key === key ? data.shots.find((s) => s.id === teeAdded.id) : undefined
  if (teeShot && teeClub && noTee !== key) {
    status = (
      <>
        {status}
        <div className="track-pill glass tee-missed" role="group" aria-label="Your tee shot wasn't tracked">
          <span>Tee shot too?</span>
          <select className="club-pick" aria-label="Club you hit off the tee" value={teeClub.id} onChange={(e) => setTeePick({ key, club: e.target.value })}>
            {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button
            className="text-btn strong"
            onClick={() => {
              const res = addTeeShot(data, round, hole, props.view, teeClub)
              if (!res.id) return
              tap(14)
              update((d) => addTeeShot(d, round, hole, props.view, teeClub, res.id).data)
              setTeeAdded({ key, id: res.id })
            }}
          >Add {displayDistance(props.view.tee!, teeShot.to, units)} {u}</button>
          <button className="circle" aria-label="Don't add the tee shot" onClick={() => setNoTee(key)}><CloseIcon size={14} /></button>
        </div>
      </>
    )
  } else if (added && stillHere) {
    status = (
      <>
        {status}
        <div className="track-pill glass" role="status">
          <span>Added {added.clubName}, {displayDistance(added.from, added.to ?? added.from, units)} {u}</span>
          <button className="text-btn strong" onClick={() => { update((d) => removeShot(d, added.id)); setTeeAdded(undefined) }}>Undo</button>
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
          disabled={!canTap}
          onClick={() => onPress(undefined)}
        >
          <BallIcon size={20} />
          {!gpsOk || !player ? (props.practice ? 'Needs GPS' : 'No GPS') : label}
        </button>
      )}
      <button
        className={showBall ? 'mic-btn' : 'btn-tinted mic-wide'}
        onClick={() => { voice.stop(); props.onTalk() }}
        aria-label={showBall ? `Talk to ${yourCaddy(data.settings)}: a score, a question or a note` : undefined}
      >
        <MicIcon size={22} />{!showBall && ` Talk to ${caddyName(data.settings)}`}
      </button>
    </div>
  )
  return { status, row }
}
