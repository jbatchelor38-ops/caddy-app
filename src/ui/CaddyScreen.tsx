import { isPutter } from '../domain/bag'
import { useState } from 'react'
import { MIN_AIMED, MIN_SHOTS, realLateral } from '../domain/learning'
import { describeWind } from '../domain/playsLike'
import type { PlaysLike } from '../domain/playsLike'
import type { Course, Shot, Units } from '../domain/types'
import { displayDistance, greenMiddle, greenSpot, trueMiddle, yardsBetween } from '../geo/geo'
import { justLogged, realAim, shotStart, TRACK_MIN_YARDS, lastFinished, logShot, pendingShot, undoShot } from '../state/game'
import { onGreen } from '../domain/green'
import { useNextShot } from '../state/nextShot'
import { useOnline } from '../platform/network'
import { useLive } from '../state/live'
import { activeRound, holeView } from '../state/round'
import { useStore } from '../state/store'
import { useCaddy } from '../state/useCaddy'
import { inUnits, planWords, unitShort } from './format'
import { ChevronRight, MicIcon, NoteIcon } from './icons'
import { CaddyLogSheet } from './CaddyLog'
import { CaddyHome } from './CaddyHome'
import { Coach } from './Coach'
import { ResetCard } from './ResetCard'
import { useWide } from './useWide'
import { SafeBoundary } from './SafeBoundary'
import { GamePlan, PlanBoundary } from './GamePlan'
import { HazardList } from './HazardList'
import { LastShot } from './LastShot'
import { LearnMore } from './LearnMore'
import { GoalCard } from './Goal'
import { PlayOptions } from './PlayOptions'
import { LieRows } from './LiePicker'
import { caddyName, inStyle, manner, yourCaddy } from '../domain/persona'
import { MIN_PROFILE_SHOTS } from '../domain/profile'
import { SpeakButton } from './Speak'
import { useNow } from './useNow'
import { shotCall } from './shotCall'
import { AskSheet } from './AskSheet'
import { TournamentCaddy } from './Tournament'
import { inTournament } from '../domain/tournament'

/** A wind reading this old gets a warning under the big number. */
const STALE_WIND_MIN = 15

export function CaddyScreen({ onCourses }: { onCourses: () => void }) {
  const { data } = useStore()
  const [showPlan, setShowPlan] = useState(false)
  const active = activeRound(data)

  if (!active) {
    return (
      <SafeBoundary message={'The caddy couldn\u2019t read your saved stats. Your rounds and scores are fine.'}>
        <CaddyHome />
      </SafeBoundary>
    )
  }

  // Checked before anything else can show: the Game Plan is advice too.
  if (inTournament(active.round)) return <TournamentCaddy round={active.round} course={active.course} view={holeView(active.round, active.course)} />

  if (showPlan) {
    return (
      <PlanBoundary onBack={() => setShowPlan(false)}>
        <GamePlan course={active.course} nineOrder={active.round.nineOrder} tee={active.round.tee} current={active.round.current} onBack={() => setShowPlan(false)} backLabel="Caddy" />
      </PlanBoundary>
    )
  }
  return <CaddyView view={holeView(active.round, active.course)} course={active.course} onCourses={onCourses} onPlan={() => setShowPlan(true)} />
}

function CaddyView({ view, course, onCourses, onPlan }: {
  view: ReturnType<typeof holeView>
  course: Course
  onCourses: () => void
  onPlan: () => void
}) {
  const { data, update } = useStore()
  const [coach, setCoach] = useState(false)
  const [asking, setAsking] = useState(false)
  const { loc, target, setTarget, weather, weatherStatus, refreshWeather } = useLive()
  const online = useOnline()
  const now = useNow()
  const windAgeMin = weather ? Math.max(0, Math.round((now - weather.at) / 60_000)) : 0
  const staleWind = Boolean(weather) && windAgeMin >= STALE_WIND_MIN
  const { hole, idx } = view
  const round = data.rounds.find((r) => r.id === data.activeRoundId)
  const units = data.settings.units
  const u = unitShort(units)
  const d = (y: number) => `${inUnits(y, units)} ${u}`
  const player = loc.fix?.position
  const caddy = useCaddy(view)
  const wide = useWide()
  const { advice, farAway, playsLike: pl, missing, hazards, choices, chosen, choose, onTee, ball, setLie } = caddy
  const [logOpen, setLogOpen] = useState(false)
  const middle = greenMiddle(hole.green)
  // With one edge of the green mapped, that's what the numbers are to.
  const spot = greenSpot(hole.green)
  // Say why there's no number, rather than a lone dash.
  const show = (to?: [number, number]) =>
    !to ? 'Not mapped' : farAway ? 'Off course' : player ? `${displayDistance(player, to, units)} ${u}` : 'Finding you'
  const good = loc.quality === 'good'
  // Your last shot here, once measured, so a chunk can be marked as a mishit.
  const lastShot = lastFinished(data, round, idx + 1)

  const call = shotCall({ data, view, course, round, caddy, target, hasFix: Boolean(loc.fix), quality: loc.quality })
  const { yardsRounded, showPl, pickYards, myStats, odds, plan, fromLog, lieNote, missingParts, why } = call
  const persona = data.settings.persona
  // "Just the Club" folds the reasons, one shot at a time. What's missing (no GPS, no map) always shows.
  const brief = Boolean(data.settings.brief) && !call.waiting
  const whyKey = `${view.idx}:${chosen?.name ?? ''}`
  const [whyFor, setWhyFor] = useState<string>()
  const folded = brief && whyFor !== whyKey
  const said = manner(persona, 'call', `${view.idx}:${chosen?.name ?? ''}`)

  const log = useNextShot<undefined>(round, idx + 1, hole, () => {
    if (!round || !player || !chosen) return
    update((d) => {
      const start = shotStart(d, round, idx + 1, player, hole, onTee, loc.fix ? loc.fix.accuracy / 0.9144 : undefined)
      return logShot(d, round, {
        club: chosen,
        ...start,
        ...realAim({ from: start.from, phone: player, club: chosen, target, middle, playsLike: pl?.playsLike }, yardsBetween),
        hole: idx + 1,
        lie: ball.lie,
        stance: ball.stance,
        advised: advice?.club?.name,
        weather,
        part: Boolean(middle && yardsBetween(player, middle) < TRACK_MIN_YARDS),
      }, yardsBetween)
    })
  })

  const settingsOff = !data.settings.useWind && !data.settings.useElevation && !data.settings.useTemperature

  const distances = (
    <>
      <span className="group-label">Distances</span>
      <div className="group">
        <div className="row-item"><span>Front</span><b>{show(hole.green.front)}</b></div>
        <div className="row-item"><span>Middle</span><b>{show(trueMiddle(hole.green))}</b></div>
        <div className="row-item"><span>Back</span><b>{show(hole.green.back)}</b></div>
        {target && <div className="row-item"><span>Target</span><b>{show(target)}</b></div>}
      </div>
    </>
  )
  // Unfolded with a target of your own there are no ways to play it to list, so the left column has room.
  const distancesLeft = wide && Boolean(target)

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="large-title">{caddyName(data.settings)}</h1>
        <div className="head-row">
          <div className="chips">
            <span className="chip">Hole {idx + 1}{idx + 1 !== hole.number ? ` · ${view.nine.name} ${hole.number}` : ` · ${view.nine.name}`}</span>
            <span className="chip">Par {hole.par}</span>
            {round && hole.yards?.[round.tee] !== undefined && <span className="chip">{d(hole.yards[round.tee]!)}</span>}
          </div>
        </div>
      </header>

      <div className="two-col">
      <div className="col">
      <div className="card hero-card">
        <div className="hero-top">
          <div className="stack">
            <span className="label">Hit</span>
            {chosen?.name ?? advice?.label
              ? <span className="hero-club">{chosen?.name ?? advice?.label}</span>
              : <span className="hero-club empty">No pick yet</span>}
          </div>
          <div className="stack end">
            <span className="label">{showPl ? 'Plays like' : target ? 'To target' : `To ${spot}`}</span>
            {pickYards !== undefined && good && !farAway
              ? <span className="hero-yards">{inUnits(showPl ? pickYards : (yardsRounded ?? 0), units)}</span>
              : <span className="hero-yards empty">{farAway ? 'Off course' : 'No yardage'}</span>}
            {showPl && good && !farAway && yardsRounded !== undefined && (
              <span className="hero-sub">{d(yardsRounded)} {target ? 'to target' : `to ${spot}`}</span>
            )}
          </div>
        </div>
        {why && !folded && <p className="body">{why}</p>}
        {why && brief && <button className="text-btn why-btn" aria-expanded={!folded} onClick={() => setWhyFor(folded ? whyKey : undefined)}>{folded ? 'Why?' : 'Hide Why'}</button>}
        {!call.waiting && persona && <p className="caddy-says">{said.after ?? said.before}</p>}
        {advice && good && !farAway && pickYards !== undefined && (
          <SpeakButton
text={inStyle(persona, 'call', `${chosen?.name ?? advice.label}. ${showPl ? `Plays like ${d(pickYards)}` : `${d(yardsRounded ?? pickYards)} ${target ? 'to your target' : `to the ${spot}`}`}.${brief ? '' : ` ${why}`}`, `${view.idx}:${chosen?.name ?? ''}`)}
            label="Read the call"
          />
        )}
        {good && showPl && staleWind && missingParts.length === 0 && (
          <div className="hero-warn">
            <span>Wind from {windAgeMin} min ago. Check the flag.</span>
            <button className="text-btn strong" onClick={refreshWeather}>Retry</button>
          </div>
        )}
        {good && missingParts.length > 0 && (
          <div className="hero-warn">
            <span>No {missingParts.join(' or ')} data, so it isn't counted.</span>
            {missing.wind && <button className="text-btn strong" onClick={refreshWeather}>Retry</button>}
          </div>
        )}
      </div>
      {good && !farAway && middle && !target && <PlayOptions key={idx} caddy={caddy} d={d} toGreen={player ? yardsBetween(player, middle) : 0} />}
      {good && !farAway && middle && target && (
        <div className="group own-target">
          <span>This is for the target you tapped. Clear it to see the ways to play the shot.</span>
          <button className="btn-small" onClick={() => setTarget(undefined)}>Clear Target</button>
        </div>
      )}
      {good && !farAway && middle && <LieRows ball={ball} setLie={setLie} />}
      <button className="btn-tinted" onClick={() => setAsking(true)}><MicIcon size={18} /> Ask or Tell {yourCaddy(data.settings, 'Your Caddy')}</button>
      {asking && round && <AskSheet round={round} course={course} view={view} caddy={caddy} onClose={() => setAsking(false)} />}
      <div className="link-row">
        <button className="text-btn plan-link" onClick={() => setCoach(true)}>Pre-Shot Routine <ChevronRight size={14} /></button>
        <button className="text-btn plan-link" onClick={onPlan}>Game Plan for every hole <ChevronRight size={14} /></button>
      </div>
      {round && <GoalCard round={round} holes={view.holes} />}
      {round && <ResetCard round={round} holes={view.holes} idx={idx} />}
      {coach && <Coach mode="routine" onClose={() => setCoach(false)} />}

      {choices.length > 1 && (
        <>
          <span className="group-label">Club</span>
          <div className="segmented" role="group" aria-label="Club">
            {choices.map((c) => (
              <button key={c.id} type="button" aria-pressed={c.id === chosen?.id} onClick={() => choose(c.id)}>
                {c.name}
              </button>
            ))}
          </div>
          {chosen && !isPutter(chosen) && advice?.kind !== 'putt' && pickYards !== undefined && !lieNote && (caddy.shown?.approach ?? true) && (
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
      {distancesLeft && distances}

      </div>
      <div className="col">
      <HazardList hazards={hazards} units={units} />

      {fromLog.lastTime && (
        <div className="card log-card">
          <span className="label"><NoteIcon size={15} /> From your Caddy Log</span>
          <p className="body">{fromLog.lastTime}</p>
        </div>
      )}

      {lastShot && <LastShot shot={lastShot} units={units} />}

      {chosen && good && !farAway && player && !loc.fix?.simulated && pickYards !== undefined && !onGreen(hole.green, player) && (
        <LogShot
          clubName={chosen.name}
          logged={justLogged(data, round, idx + 1, player, yardsBetween)}
          onLog={() => log(undefined)}
          onUndo={(id) => update((d) => undoShot(d, id))}
          pending={Boolean(pendingShot(data, round, idx + 1))}
        />
      )}

      {round && (
        <button className="btn-tinted" onClick={() => setLogOpen(true)}><NoteIcon /> Caddy Log: What Really Happened</button>
      )}
      {logOpen && round && (
        <CaddyLogSheet
          round={round}
          course={course}
          hole={idx + 1}
          par={hole.par}
          defaults={{
            club: chosen?.name,
            plan: farAway ? undefined : planWords(chosen?.name, plan, units, Boolean(target)),
            onTee,
            shot: pendingShot(data, round, idx + 1) ?? lastShot,
          }}
          onClose={() => setLogOpen(false)}
        />
      )}

      {chosen && myStats && myStats.count >= 3 && (
        <>
          <span className="group-label">Your {chosen.name}</span>
          <div className="group">
            <div className="row-item">
              <span>Clean strikes (GPS, with roll)</span>
              <b>{d(myStats.average)}{myStats.count < MIN_SHOTS ? ' (early read)' : ''}</b>
            </div>
            {myStats.aimed >= MIN_AIMED && myStats.lateral !== undefined && (
              <div className="row-item">
                <span>Usual miss</span>
                <b>
                  {realLateral(myStats) === undefined ? 'No clear side' : `${d(Math.abs(myStats.lateral))} ${myStats.lateral > 0 ? 'right' : 'left'}`}
                  {myStats.depth !== undefined && Math.abs(myStats.depth) >= 4 ? `, ${d(Math.abs(myStats.depth))} ${myStats.depth > 0 ? 'long' : 'short'}` : ''}
                </b>
              </div>
            )}
          </div>
          <p className="footnote">From {myStats.count} clean strike{myStats.count === 1 ? '' : 's'} you've logged{odds && odds.mishits > 0 && (odds.shots > myStats.count || odds.shots >= MIN_PROFILE_SHOTS) ? `. Counting every swing, ${odds.mishits} of the last ${odds.shots} ${odds.mishits === 1 ? 'was a mishit' : 'were mishits'}` : ''}. Tap the club on the Game tab to see them all.</p>
        </>
      )}

      {!distancesLeft && distances}

      {showPl && good && <PlaysLikeMath pl={showPl} units={units} target={target ? 'To target' : `To ${spot}`} missing={missing} retry={refreshWeather} />}

      {!settingsOff && weatherStatus === 'error' && (
        <div className="group">
          <button className="row-item link" onClick={refreshWeather}>
            <span>
              {weather
                ? `${online ? "Couldn't refresh the weather" : 'No signal'}. Using the reading from ${windAgeMin} min ago (${clock(weather.at)}).`
                : online ? "Couldn't get the weather." : 'No signal, so wind and temperature aren\'t counted.'}
            </span>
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
        <LearnMore short={<>Plays-like is an estimate.{weather ? ` Weather as of ${clock(weather.at)}.` : ''}</>}>
          Club picks use the carry distances in your bag. Wind and temperature come
          from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, ground height
          from USGS, with the rules of thumb caddies use. Forecast wind can differ under the trees, so check the
          treetops and the flag too.
        </LearnMore>
      )}
      </div>
      </div>
    </div>
  )
}

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** Shows the sum behind the plays-like number, one line per adjustment that changes something. */
function PlaysLikeMath({ pl, units, target, missing, retry }: {
  pl: PlaysLike
  units: Units
  target: string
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
        <div className="row-item"><span>{target}</span><b>{base} {u}</b></div>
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
      <LearnMore short="How it's worked out.">
        Headwind adds about 1% per mph, tailwind takes off about half that. Every 3 ft up adds a yard.
        Each 10°F under 70 adds about 1%.
      </LearnMore>
    </>
  )
}

/** Logs the shot you're about to hit, so the caddy learns your distances and misses. */

function LogShot({ clubName, logged, onLog, onUndo, pending }: {
  clubName: string
  logged?: Shot
  onLog: () => void
  onUndo: (id: string) => void
  pending: boolean
}) {
  if (logged) {
    return (
      <div className="logged">
        <span>Logged your {logged.clubName}. At your ball, tap <b>At My Ball</b> on the Hole tab.</span>
        <button className="text-btn strong" onClick={() => onUndo(logged.id)}>Undo</button>
      </div>
    )
  }
  return (
    <>
      <button className="btn-filled" onClick={onLog}>Log This Shot: {clubName}</button>
      <p className="footnote">
        {pending ? 'Your last shot will be marked as finishing where you stand now. ' : ''}
        Tap just before a full swing, from the ball.
      </p>
    </>
  )
}
