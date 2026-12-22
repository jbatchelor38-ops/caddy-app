import { useEffect, useState } from 'react'
import { clubTip, MIN_AIMED, MIN_SHOTS, realLateral, statsForClub } from '../domain/learning'
import { aimSide, describeWind, makesNoDifference } from '../domain/playsLike'
import { hazardLabel } from '../domain/strategy'
import type { ShotPlan } from '../domain/strategy'
import type { PlaysLike } from '../domain/playsLike'
import type { Course, Shot, Units } from '../domain/types'
import { displayDistance, greenMiddle, greenSpot, trueMiddle, yardsBetween } from '../geo/geo'
import { justLogged, lastFinished, logShot, pendingShot, undoShot } from '../state/game'
import { useOnline } from '../platform/network'
import { useLive } from '../state/live'
import { activeRound, holeView } from '../state/round'
import { useStore } from '../state/store'
import { useCaddy } from '../state/useCaddy'
import { planWords, unitShort } from './format'
import { ChevronRight, NoteIcon } from './icons'
import { CaddyLogSheet } from './CaddyLog'
import { logAdvice } from '../state/log'
import { CaddyHome } from './CaddyHome'
import { Coach } from './Coach'
import { ResetCard } from './ResetCard'
import { SafeBoundary } from './SafeBoundary'
import { GamePlan, PlanBoundary } from './GamePlan'
import { LastShot } from './LastShot'
import { LearnMore } from './LearnMore'
import { GoalCard } from './Goal'
import { PlayOptions } from './PlayOptions'
import { LieRows } from './LiePicker'
import { lieTip, stanceTip } from '../domain/lie'
import { lieFactorWords, realWorld } from '../domain/profile'
import { SpeakButton } from './Speak'

/** A wind reading this old gets a warning under the big number. */
const STALE_WIND_MIN = 15

export function CaddyScreen({ onCourses }: { onCourses: () => void }) {
  const { data } = useStore()
  const [showPlan, setShowPlan] = useState(false)
  const active = activeRound(data)

  if (!active) {
    return (
      <SafeBoundary message="The caddy couldn\u2019t read your saved stats. Your rounds and scores are fine.">
        <CaddyHome />
      </SafeBoundary>
    )
  }

  if (showPlan) {
    return (
      <PlanBoundary onBack={() => setShowPlan(false)}>
        <GamePlan course={active.course} nineOrder={active.round.nineOrder} tee={active.round.tee} current={active.round.current} onBack={() => setShowPlan(false)} backLabel="Caddy" />
      </PlanBoundary>
    )
  }
  return <CaddyView view={holeView(active.round, active.course)} course={active.course} onCourses={onCourses} onPlan={() => setShowPlan(true)} />
}

/** Yards in the user's units, rounded. */
function inUnits(yards: number, units: Units) {
  return units === 'yards' ? Math.round(yards) : Math.round(yards * 0.9144)
}

/** Yards to aim right (+) or left (−) for the crosswind. */
function windAim(pl: PlaysLike | undefined): number {
  const side = pl ? aimSide(pl) : undefined
  return side && pl?.driftYards ? (side === 'right' ? pl.driftYards : -pl.driftYards) : 0
}

/** "Aim 6 yd left of the middle: your 7 Iron misses right, water right of the green." */
function planSentence(plan: ShotPlan, units: Units, spot: 'middle' | 'front' | 'back'): string {
  const why = plan.reasons.length ? `: ${plan.reasons.join(', ')}` : ''
  const n = Math.abs(plan.shift)
  const side = plan.shift > 0 ? 'right' : 'left'
  const d = (y: number) => `${inUnits(y, units)} ${unitShort(units)}`
  const amount = `${d(n)} ${side}`
  if (plan.kind === 'approach') {
    if (n < 3) return `Aim at the ${spot} of the green${why}.`
    if (n >= 12) return `Aim at the ${side} edge of the green${why}.`
    return `Aim ${amount} of the ${spot}${why}.`
  }
  const lands = `Your ${plan.club} lands about ${d(plan.yards)} from you`
  // It may be a dogleg: say which side, not a spot on the straight line.
  if (!plan.exact) return n < 3 ? `${lands}.` : `Favor the ${side} side${why}. ${lands}.`
  const leaves = plan.leaves !== undefined ? `, leaving about ${d(plan.leaves)}` : ''
  const ref = plan.toFairway ? 'your fairway target' : 'the line to the green'
  if (n < 3) return `${lands}${leaves}. Aim at ${plan.toFairway ? 'your fairway target' : 'the green'}${why}.`
  return `${lands}${leaves}. Aim ${amount} of ${ref}${why}.`
}

/** "Aim 6 yd right", capped so it never points far off at trouble. */
function aimText(yards: number, units: Units): string | undefined {
  const r = Math.round(yards)
  if (Math.abs(r) < 3) return undefined
  const side = r > 0 ? 'right' : 'left'
  if (Math.abs(r) >= 12) return `Aim well ${side}, at the ${side} edge of the green`
  return `Aim ${inUnits(Math.abs(r), units)} ${unitShort(units)} ${side}`
}

function CaddyView({ view, course, onCourses, onPlan }: {
  view: ReturnType<typeof holeView>
  course: Course
  onCourses: () => void
  onPlan: () => void
}) {
  const { data, update } = useStore()
  const [coach, setCoach] = useState(false)
  const { loc, target, weather, weatherStatus, refreshWeather } = useLive()
  const online = useOnline()
  // A clock that ticks each minute, to say how old the wind reading is.
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  const windAgeMin = weather ? Math.max(0, Math.round((now - weather.at) / 60_000)) : 0
  const staleWind = Boolean(weather) && windAgeMin >= STALE_WIND_MIN
  const { hole, idx } = view
  const round = data.rounds.find((r) => r.id === data.activeRoundId)
  const units = data.settings.units
  const u = unitShort(units)
  const d = (y: number) => `${inUnits(y, units)} ${u}`
  const player = loc.fix?.position
  const caddy = useCaddy(view)
  const { advice, yards, farAway, playsLike: pl, clubInWind, clubUp, clubUpReason, missing, learned, hazards, plan: chosenPlan, choices, chosen, picked, choose, onTee, lie, steadier, ball, setLie, lieCost, switched } = caddy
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

  const yardsRounded = yards !== undefined ? Math.round(yards) : undefined
  // A plays-like that changes nothing isn't worth showing.
  const showPl = pl && !makesNoDifference(pl) ? pl : undefined
  // The club is picked for this: plays-like when known, else the straight distance.
  const pickYards = pl ? pl.playsLike : yardsRounded
  // Your usual miss with this club, from logged shots, plus the crosswind.
  const myStats = statsForClub(learned.stats, chosen)
  const odds = chosen ? realWorld(data.shots, chosen, myStats) : undefined
  const tip = clubTip(myStats, learned.greens, chosen?.name ?? '')
  const wAim = windAim(showPl)
  const aim = aimText(wAim + tip.aimYards, units)
  // The caddy's plan for the club in hand: where to aim, from your misses and the trouble.
  const plan = good ? chosenPlan : undefined
  const where = target ? 'your target' : `the ${spot}`
  // What your Caddy Log says: last time on this hole, and your habits with this club.
  const fromLog = round ? logAdvice(data, round, course, idx + 1, chosen?.name, d) : { lastTime: undefined, clubTip: undefined }
  const missingParts = [missing.wind && 'wind', missing.elevation && 'slope', missing.temperature && 'temperature'].filter(Boolean) as string[]

  const lieNote = lieTip(lie)
  const lieNotes = [lieNote, stanceTip(ball.stance), lie && lieCost && lieCost.factor < 1 ? lieFactorWords(lie, lieCost) : undefined].filter((t): t is string => Boolean(t))
  let why = ''
  if (!loc.fix) why = 'Waiting for GPS.'
  else if (!good) why = 'GPS is weak, so the caddy is holding off until your position is sure.'
  else if (farAway) why = "You're not on this hole yet. The caddy picks a club once you're within reach of the green."
  else if (course.unplaced) why = "This course isn't on the map yet, so there are no yardages or club picks. Your score still counts."
  else if (!middle && !target) why = 'Map this green on the Hole tab, or tap a target, and the caddy will pick a club.'
  else if (advice) {
    const tips: string[] = []
    if (plan) tips.push(planSentence(plan, units, spot))
    if (plan?.warning) tips.push(plan.warning)
    if (!plan && aim && advice.kind !== 'putt' && advice.kind !== 'pitch' && advice.kind !== 'driver') {
      const why = [tip.aimYards && tip.reason ? tip.reason.replace(/^You miss/, 'you miss') : '', wAim ? 'the crosswind' : ''].filter(Boolean)
      tips.push(`${aim}${why.length ? ` (${why.join(', plus ')})` : ''}.`)
    }
    if (picked && chosen && advice.club && advice.kind !== 'putt')
      tips.push(`Your pick, the ${chosen.name}, carries ${d(chosen.carry)}. The caddy's call was the ${advice.club.name}.`)
    else if (lie === 'recovery' || (lie === 'greensideBunker' && advice.kind === 'pitch')) tips.push(`Use your ${advice.club?.name}.`)
    else if (advice.kind === 'putt') tips.push("You're right by the green. Putt if it's smooth, chip if there's fringe in the way.")
    else if (advice.kind === 'pitch') tips.push(`A soft pitch with your ${advice.club?.name}.`)
    else if (steadier) tips.unshift(`Your ${steadier.club.name} over the ${steadier.instead.name}: ${steadier.why}`)
    else if (switched) tips.unshift(switched.why)
    else if (advice.kind === 'layup' && lie && lieNote) {
      if (!plan) tips.push(`It's ${d(yards ?? 0)} to ${where}. Move it up with your ${advice.club?.name} and go from there.`)
    }
    else if (advice.kind === 'layup') tips.push(`It's ${d(yards ?? 0)} to ${where}, more than your longest club. Lay up with your ${advice.club?.name} to a spot you like.`)
    else if (advice.kind === 'driver' && plan) {
      if (plan.warning) tips.push('Or tap the map for a lay-up spot.')
    }
    else if (advice.kind === 'driver')
      tips.push(
        learned.teeMiss
          ? `Driver off the tee. You miss ${learned.teeMiss} more than ${learned.teeMiss === 'right' ? 'left' : 'right'} off the tee, so aim down the ${learned.teeMiss === 'right' ? 'left' : 'right'} side.`
          : 'Driver off the tee. Tap the map to see a club for a lay-up spot instead.',
      )
    else if (advice.kind === 'between' && advice.alternative)
      tips.push(
        clubUp
          ? clubUpReason === 'uphill'
            ? `Between your ${advice.alternative.name} and ${advice.club?.name}. Uphill, take the ${advice.club?.name}.`
            : clubUpReason === 'wind'
            ? `Between your ${advice.alternative.name} and ${advice.club?.name}. Into the wind, take the ${advice.club?.name} and swing easy.`
            : `Between your ${advice.alternative.name} and ${advice.club?.name}. You come up short more than long, so take the ${advice.club?.name}.`
          : `Between your ${advice.club?.name} and ${advice.alternative.name}. ${advice.club?.name} is closer.`,
      )
    else tips.push(`Your ${advice.club?.name} carries ${d(advice.club?.carry ?? 0)}.`)
    tips.unshift(...lieNotes)
    if (clubInWind) {
      const c = clubInWind
      tips.push(`${c.carries < c.club.carry ? 'Into' : 'With'} this wind your ${c.club.name} carries about ${d(c.carries)}, not ${d(c.club.carry)}.`)
    }
    if (showPl?.gustPlaysLike) tips.push(`In the gusts it plays up to ${d(showPl.gustPlaysLike)}: keep it low and wait for a lull.`)
    if (showPl?.strongWind) tips.push('Strong wind: these numbers are rough. Take at least one more club and hit it low.')
    if (fromLog.clubTip && advice.kind !== 'putt') tips.push(`From your Caddy Log: ${fromLog.clubTip}`)
    why = tips.join(' ')
  }

  const settingsOff = !data.settings.useWind && !data.settings.useElevation && !data.settings.useTemperature

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="large-title">Caddy</h1>
        <div className="head-row">
          <div className="chips">
            <span className="chip">Hole {idx + 1}{idx + 1 !== hole.number ? ` · ${view.nine.name} ${hole.number}` : ` · ${view.nine.name}`}</span>
            <span className="chip">Par {hole.par}</span>
            {round && hole.yards?.[round.tee] !== undefined && <span className="chip">{d(hole.yards[round.tee]!)}</span>}
          </div>
        </div>
      </header>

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
        {why && <p className="body">{why}</p>}
        {advice && good && !farAway && pickYards !== undefined && (
          <SpeakButton
            text={`${chosen?.name ?? advice.label}. ${showPl ? `Plays like ${d(pickYards)}` : `${d(yardsRounded ?? pickYards)} ${target ? 'to your target' : `to the ${spot}`}`}. ${why}`}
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
      {good && !farAway && middle && <LieRows ball={ball} setLie={setLie} />}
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
          {chosen && pickYards !== undefined && !lieNote && (caddy.shown?.approach ?? true) && (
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

      {hazards.length > 0 && (
        <>
          <span className="group-label">Trouble ahead</span>
          <div className="group">
            {hazards.map((r) => (
              <div key={r.hazard.id} className="row-item hazard-row">
                <span className="stack">
                  <span><i className={`hz hz-${r.hazard.kind}`} aria-hidden="true" /> {hazardLabel(r)}</span>
                  {r.side === 'across' ? (
                    <span className="secondary small">{d(r.reachPlays ?? r.reach)} to reach{r.reachPlays !== undefined ? ' today' : ''}</span>
                  ) : (
                    <span className="secondary small">{r.alongside ? 'Beside you now' : r.spot ? 'One spot' : `Starts ${d(r.reach)}`}</span>
                  )}
                </span>
                {r.side === 'across' ? (
                  <span className="stack end">
                    <b>{inUnits(r.clearPlays ?? r.clear, units)}</b>
                    <span className="secondary small">{r.clearPlays !== undefined ? `to clear today (${d(r.clear)})` : 'to clear'}</span>
                  </span>
                ) : (
                  <span className="stack end">
                    <b>{inUnits(r.spot ? r.reach : r.clear, units)}</b>
                    <span className="secondary small">{r.spot ? 'to it' : 'ends'}</span>
                  </span>
                )}
              </div>
            ))}
          </div>
          <p className="footnote">
            {hazards.some((r) => r.clearPlays !== undefined) ? 'Today counts the wind and temperature. ' : ''}
            Across your line: to its near and far banks on your line. Beside it: to where it starts and ends.
          </p>
        </>
      )}

      {fromLog.lastTime && (
        <div className="card log-card">
          <span className="label"><NoteIcon size={15} /> From your Caddy Log</span>
          <p className="body">{fromLog.lastTime}</p>
        </div>
      )}

      {lastShot && <LastShot shot={lastShot} units={units} />}

      {chosen && good && !farAway && player && !loc.fix?.simulated && pickYards !== undefined && pickYards >= LOG_MIN_YARDS && (
        <LogShot
          clubName={chosen.name}
          logged={justLogged(data, round, idx + 1, player, yardsBetween)}
          onLog={() => {
            if (!round) return
            // Only record an aim the shot was really played at: a spot you
            // tapped, or the green when this club can reach it. A drive or
            // lay-up "aimed at the green" would read as a huge miss.
            const aimAt = target ?? middle
            const aimYards = aimAt ? yardsBetween(player, aimAt) : undefined
            const realAim = aimAt && aimYards !== undefined && (target || Math.abs(aimYards - chosen.carry) <= chosen.carry * 0.15)
            update((d) =>
              logShot(d, round, {
                club: chosen,
                from: player,
                ...(realAim ? { aim: aimAt, aimYards, playsLike: pl?.playsLike } : {}),
                hole: idx + 1,
                lie: ball.lie,
                stance: ball.stance,
                error: loc.fix ? loc.fix.accuracy / 0.9144 : undefined,
              }, yardsBetween),
            )
          }}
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
          <p className="footnote">From {myStats.count} clean strike{myStats.count === 1 ? '' : 's'} you've logged{odds && odds.mishits > 0 ? `. Counting every swing, ${odds.mishits} of the last ${odds.shots} ${odds.mishits === 1 ? 'was a mishit' : 'were mishits'}` : ''}. Tap the club on the Game tab to see them all.</p>
        </>
      )}

      <span className="group-label">Distances</span>
      <div className="group">
        <div className="row-item"><span>Front</span><b>{show(hole.green.front)}</b></div>
        <div className="row-item"><span>Middle</span><b>{show(trueMiddle(hole.green))}</b></div>
        <div className="row-item"><span>Back</span><b>{show(hole.green.back)}</b></div>
        {target && <div className="row-item"><span>Target</span><b>{show(target)}</b></div>}
      </div>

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
/** Chips, pitches and putts aren't logged: they'd only muddy your full-swing distances. */
const LOG_MIN_YARDS = 50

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
