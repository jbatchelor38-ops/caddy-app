import { useEffect, useMemo, useRef, useState } from 'react'
import type { Course, GreenPoints, Hazard, HazardKind, Hole, HoleScore, LngLat, Round, RoundGoal } from '../domain/types'
import { holeAtSunset, holesBeforeSunset, sunsetAt } from '../domain/daylight'
import { HAZARD_NAMES } from '../domain/strategy'
import { displayDistance, greenMiddle, greenSpot, yardsBetween } from '../geo/geo'
import { useOnline } from '../platform/network'
import { primeSpeech, putOffWarming } from '../platform/speech'
import { createScreenAwake } from '../platform/wakeLock'
import { newId, withCourse, withRound } from '../state/helpers'
import { MAX_HAZARDS } from '../state/data'
import { useLive } from '../state/live'
import { BigNumbers, useBigNumbers } from './BigNumbers'
import { BrandLine } from './BrandLine'
import { BackupNudge, RestoreMapsCard } from './Backup'
import { holeView, nineChoices } from '../state/round'
import { prefetchHoleHeights, useCaddy } from '../state/useCaddy'
import { aimPending, shotForNote } from '../state/game'
import { makesNoDifference } from '../domain/playsLike'
import { useStore } from '../state/store'
import { mappedHoleCount } from '../state/maps'
import { courseSections, usualCourse } from '../state/courseLibrary'
import { planWords, unitShort } from './format'
import { ballCall } from './ballCall'
import { liveHole } from './liveHole'
import { shotCall } from './shotCall'
import { manner } from '../domain/persona'
import { BigNumbersIcon, ChevronLeft, ChevronRight, CloseIcon, FlagIcon, NoteIcon, PencilIcon, PinIcon, SparkleIcon } from './icons'
import { CaddyLogSheet } from './CaddyLog'
import { GroupScores, GroupSetup } from './GroupScores'
import { groupWaiting, newPlayer } from '../state/log'
import { useShotTracker } from './ShotTracker'
import { ScoreChip, ScorePanel, useScoreOpen } from './ScoreBar'
import { VoiceNoteSheet } from './VoiceNote'
import { AskSheet } from './AskSheet'
import { MapView } from './MapView'
import { ResetCard } from './ResetCard'
import { LearnMore } from './LearnMore'
import { GoalPicker } from './Goal'
import { useNow } from './useNow'
import { useSplit } from './useWide'
import { LiePill } from './LiePicker'
import { GreenPanel } from './GreenPanel'
import { ConditionsPill, SidePanel } from './SidePanel'
import { clampPin, readGreen } from '../domain/green'
import { atNextTee, otherTee, scoreHint } from '../domain/quickScore'
import { bearingBetween, trueMiddle } from '../geo/geo'
import { pendingShot } from '../state/game'
import { inTournament } from '../domain/tournament'
import { OfflineRow } from './OfflineRow'
import { TournamentRules, TournamentSwitch } from './Tournament'
import { usualNines, usualTee } from '../state/plan'

const EDGE_LETTER = { front: 'F', middle: 'M', back: 'B' } as const
const EDGE_NAME = { front: 'Front', middle: 'Middle', back: 'Back' } as const
type EditPoint = 'tee' | 'fairway' | 'front' | 'middle' | 'back'
type TapMode = 'target' | 'pin' | 'practice' | 'hazard' | EditPoint

const screenAwake = createScreenAwake()

/** Zooms to the green inside this many yards, and back out past the second one, so it doesn't flap at the line. */
const ZOOM_IN_YARDS = 60
const ZOOM_OUT_YARDS = 80
/** This far past the tee the map frames the rest of the hole, and again each time you've moved this much. */
const AHEAD_YARDS = 60

interface Scored { roundId: string; idx: number; before: HoleScore; after: HoleScore }
const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
/** Rounds whose sunset warning was put away, while the app is open. */
const sunsetSeen = new Set<string>()
/** Long enough to notice a wrong tap on the way to the next tee. */
const SCORED_MS = 12_000

export function HoleScreen({ onAskCaddy, onCourses, onCard, onMenuClose }: {
  onAskCaddy: () => void
  onCourses: (courseId?: string, check?: boolean) => void
  onCard: () => void
  /** Closes the menu that the map tools hide behind on an upright phone. */
  onMenuClose?: () => void
}) {
  const { data } = useStore()
  const round = data.rounds.find((r) => r.id === data.activeRoundId && !r.finishedAt)
  const course = round && data.courses.find((c) => c.id === round.courseId)
  if (!round || !course) return <StartRound onCourses={onCourses} />
  return <HoleView round={round} course={course} onAskCaddy={onAskCaddy} onCourses={onCourses} onCard={onCard} onMenuClose={onMenuClose} />
}

function StartRound({ onCourses }: { onCourses: (courseId?: string) => void }) {
  const { data, update } = useStore()
  const [courseId, setCourseId] = useState(() => usualCourse(data)?.id ?? '')
  const course = data.courses.find((c) => c.id === courseId)
  // Start with what you played last: here if you've been, else anywhere.
  const [picked, setLength] = useState<9 | 18>()
  const length = picked ?? ((course && usualNines(data, course)?.length === 2) ? 18 : course?.nines.length === 1 || data.rounds[0]?.nineOrder.length === 1 ? 9 : 18)
  const [pickedOrder, setOrder] = useState<string>()
  const [pickedTee, setTee] = useState('')
  // A tee picked for one course may not exist on the next one.
  const tee = course?.tees.includes(pickedTee) ? pickedTee : (course ? usualTee(data, course) : '')
  const [goal, setGoal] = useState<RoundGoal>()
  const [players, setPlayers] = useState<string[]>([])
  const [tournament, setTournament] = useState(false)
  const now = useNow()
  const sections = useMemo(() => courseSections(data), [data])

  const orders = useMemo(() => {
    if (!course) return []
    const n = course.nines.map((x) => x.name)
    return nineChoices(n)
  }, [course])

  if (!course) return <div className="page"><p>Add a course first.</p></div>
  // A one-nine course plays 18 as twice around.
  const has18 = orders.some((o) => o.group === 18)
  const holesCount = has18 ? length : 9
  const shown = orders.filter((o) => o.group === holesCount)
  const usual = usualNines(data, course, holesCount / 9)?.join(',')
  const orderValue = [pickedOrder, usual].find((v) => shown.some((o) => o.v === v)) ?? shown[0]?.v ?? '0'
  // Another course starts from what you played there, not from what you picked for this one.
  const changeCourse = (id: string) => {
    setCourseId(id)
    setLength(undefined)
    setOrder(undefined)
    setTee('')
    setGoal(undefined)
  }

  const sunset = course.unplaced ? undefined : sunsetAt(course.center, now)
  const fit = sunset && holesBeforeSunset(sunset, now, holesCount)

  const start = () => {
    const nineOrder = orderValue.split(',').map(Number)
    const round: Round = {
      id: newId('round'),
      courseId: course.id,
      courseName: course.name,
      nineOrder,
      tee,
      startedAt: Date.now(),
      scores: Array.from({ length: nineOrder.length * 9 }, () => ({})),
      current: 0,
    }
    if (goal) round.goal = goal
    if (tournament) round.tournament = true
    if (players.length) round.group = players.map((n) => newPlayer(n, round.scores.length))
    update((d) => ({ ...d, rounds: [round, ...d.rounds], activeRoundId: round.id }))
  }

  return (
    <>
    {/* Sunset over a green: the whole New Round screen sits on it. Decoration only. */}
    <div className="photo-bg bg-play" aria-hidden="true" />
    <div className="page photo-scope new-round">
      <header className="page-head">
        <div className="stack">
          <BrandLine />
          <h1 className="large-title">New Round</h1>
          <span className="secondary">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
          {sunset && sunset > now && <span className="secondary small">Sunset {clock(sunset)}{fit ? `, time for about ${fit} hole${fit === 1 ? '' : 's'}` : ''}</span>}
        </div>
        {has18 && (
          <div className="segmented compact head-seg" role="group" aria-label="Number of holes">
            {([18, 9] as const).map((n) => (
              <button key={n} type="button" aria-pressed={holesCount === n} onClick={() => { setLength(n); setGoal(undefined) }}>
                {n} Holes
              </button>
            ))}
          </div>
        )}
      </header>
      <BackupNudge />
      <RestoreMapsCard courseId={courseId} />
      <div className="group">
        <label className="row-item">
          <span>Course</span>
          <select value={courseId} onChange={(e) => changeCourse(e.target.value)}>
            {([['Favorites', sections.favorites], ['Recently Played', sections.recent], ['Other Courses', sections.others], ['Played Before', sections.before]] as const).map(([name, list]) =>
              list.length ? (
                <optgroup key={name} label={name}>
                  {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </optgroup>
              ) : null,
            )}
          </select>
        </label>
        {/* Side by side, so the whole page fits the folded screen. Large text stacks them. */}
        <div className="row-pair">
          <label className="row-item">
            <span>{holesCount === 18 ? 'Nines' : 'Nine'}</span>
            <select value={orderValue} onChange={(e) => setOrder(e.target.value)}>
              {shown.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
            </select>
          </label>
          <label className="row-item">
            <span>Tees</span>
            <select value={tee} onChange={(e) => setTee(e.target.value)}>
              {course.tees.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
        </div>
        <GoalPicker key={`${course.id}:${holesCount}`} course={course} nineOrder={orderValue.split(',').map(Number)} tee={tee} goal={goal} onChange={setGoal} />
        <GroupSetup names={players} setNames={setPlayers} />
        <TournamentSwitch on={tournament} onChange={setTournament} />
      </div>
      {tournament && <TournamentRules />}
      <button className="btn-filled" onClick={start}>Start Round</button>
      {course.unplaced && (
        <>
          <button className="btn-tinted" onClick={() => onCourses(course.id)}>Find Course on the Map</button>
          <p className="footnote">
            This course isn't on the map yet. You can still keep score. Yardages, wind and club picks start once it's
            found and its greens are mapped.
          </p>
        </>
      )}
      {course.parsUnchecked && (
        <p className="footnote warn">The pars here are stand-ins. Check them in Courses &amp; Settings so the caddy plays each hole right.</p>
      )}
      {!course.unplaced && mappedHoleCount(course) < course.nines.reduce((n, x) => n + x.holes.length, 0) && (
        <LearnMore short="Holes that aren't mapped yet show a Map This Hole button.">
          Map one from home by tapping the satellite photo, or on the course by standing on the spot.
        </LearnMore>
      )}
      <div className="group">
        <OfflineRow course={course} />
        <button className="row-item link" onClick={() => onCourses()}>
          <span>Courses &amp; Settings</span>
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
    </>
  )
}

function HoleView({ round, course, onAskCaddy, onCourses, onCard, onMenuClose }: {
  round: Round
  course: Course
  onAskCaddy: () => void
  onCourses: (courseId?: string) => void
  onCard: () => void
  onMenuClose?: () => void
}) {
  const { data, update } = useStore()
  const online = useOnline()
  const { loc, target, setTarget, weather } = useLive()
  const { fix, quality, error, denied, retry, practice, setPractice } = loc
  const units = data.settings.units
  const view = holeView(round, course)
  const { holes, idx, hole, nineIdx, nine } = view

  const [mode, setMode] = useState<TapMode>('target')
  const [editing, setEditing] = useState(false)
  const [shownHole, setShownHole] = useState(idx)
  const [undo, setUndo] = useState<Hole | undefined>()
  const [flash, setFlash] = useState<{ id: string; n: number }>()
  // Mapping trouble: which kind, and the first end while waiting for the second.
  const [hazardKind, setHazardKind] = useState<HazardKind>('water')
  const [draft, setDraft] = useState<LngLat | undefined>()
  const [screenOn, setScreenOn] = useState(true)
  // The screen uses the most battery, so the saver lets it sleep.
  const awake = data.settings.keepScreenOn && !data.settings.batterySaver
  const [logOpen, setLogOpen] = useState(false)
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  // Unfolded and sideways: the map fills the left half, everything about the hole the right half.
  const split = useSplit()
  // Hide Info: just the hole, across the whole screen.
  const [hideInfo, setHideInfo] = useState(false)
  const [bigNumbers, setBigNumbers] = useBigNumbers()
  // The pills sit against the hole card, however tall large text makes it.
  const holeEl = useRef<HTMLDivElement>(null)
  const barEl = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!barEl.current || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => holeEl.current?.style.setProperty('--bar-h', `${barEl.current?.offsetHeight ?? 120}px`))
    ro.observe(barEl.current)
    return () => ro.disconnect()
  }, [])
  // Big Numbers starts under whatever the pills are saying.
  const statusEl = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!statusEl.current || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => holeEl.current?.style.setProperty('--status-h', `${statusEl.current?.offsetHeight ?? 40}px`))
    ro.observe(statusEl.current)
    return () => ro.disconnect()
  }, [])
  // The menu button (in App) sits just above the bottom panel, whatever that is showing.
  const sheetEl = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!sheetEl.current || typeof ResizeObserver === 'undefined') return
    const app = sheetEl.current.closest<HTMLElement>('.app')
    const ro = new ResizeObserver(() => app?.style.setProperty('--sheet-h', `${sheetEl.current?.offsetHeight ?? 70}px`))
    ro.observe(sheetEl.current)
    return () => {
      ro.disconnect()
      app?.style.removeProperty('--sheet-h')
    }
  }, [])
  const [mapMoved, setMapMoved] = useState(false)
  const [refit, setRefit] = useState(0)
  const [closeIn, setCloseIn] = useState(false)
  const [aheadFrom, setAheadFrom] = useState<number>()
  const [stayed, setStayed] = useState<number>()
  // The hole a quick score just finished, shown with an Undo for a few seconds.
  const [, setSunsetPut] = useState(0)
  const [scored, setScored] = useState<Scored>()
  useEffect(() => {
    if (!scored) return
    const t = setTimeout(() => setScored(undefined), SCORED_MS)
    return () => clearTimeout(t)
  }, [scored])

  // A target belongs to one hole: drop it when the hole changes.
  if (shownHole !== idx) {
    setShownHole(idx)
    setFlash(undefined)
    setTarget(undefined)
    setUndo(undefined)
    setDraft(undefined)
    setCloseIn(false)
    setAheadFrom(undefined)
    if (mode === 'pin') setMode('target')
  }

  useEffect(() => {
    if (!awake) return
    screenAwake.enable(setScreenOn)
    return () => screenAwake.disable()
  }, [awake])

  const trusted = quality === 'good'
  const player = fix?.position
  const middle = greenMiddle(hole.green)
  const dist = (p?: LngLat) => (player && p ? displayDistance(player, p, units) : undefined)
  const caddy = useCaddy(view)
  const rules = inTournament(round)
  const { advice, farAway, playsLike, plan, landing, hazards, chosen, picked, onTee, ball, setLie } = caddy
  const noteShot = shotForNote(data, round, idx + 1)
  const toMiddle = player && middle ? yardsBetween(player, middle) : undefined
  // A shot still being tracked in comes first: the score waits until it's finished, or you're on the green.
  const tracking = Boolean(pendingShot(data, round, idx + 1))
  const nearGreenNow = toMiddle !== undefined && toMiddle < (tracking ? 12 : 40)
  // What the shots you tracked here add up to, offered until you score the hole.
  const hint = scoreHint(hole, round.scores[idx] ?? {}, data.shots.filter((s) => s.roundId === round.id && s.source === 'app' && s.hole === idx + 1))
  // A chip you never marked as finished doesn't hold you on this hole: you've walked off the green.
  const chipLeft = Boolean(pendingShot(data, round, idx + 1)?.partial)
  const holeDone = round.scores[idx]?.strokes !== undefined || Boolean(hint) || chipLeft
  const nextTee = trusted && !fix?.simulated && (!tracking || chipLeft) && stayed !== idx && atNextTee(player, hole, holes[idx + 1], holeDone)
  // Any other tee only when nothing is going on here: this hole isn't started, or it's done.
  const untouched = !data.shots.some((s) => s.roundId === round.id && s.source === 'app' && s.hole === idx + 1)
  const away = !nextTee && trusted && !fix?.simulated && !tracking && stayed !== idx && (untouched || holeDone) ? otherTee(player, holes, idx, round.scores) : undefined
  const teeOf = nextTee ? idx + 1 : away
  const score = useScoreOpen(round, idx, nearGreenNow || nextTee)
  const near = data.settings.zoomGreen && trusted && !farAway && toMiddle !== undefined && toMiddle < (closeIn ? ZOOM_OUT_YARDS : ZOOM_IN_YARDS)
  // Down the hole, the tee behind you is wasted screen: frame what's left, again after every 60 yards or so.
  const past = player && hole.tee ? yardsBetween(player, hole.tee) : 0
  const ahead = data.settings.zoomGreen && trusted && !farAway && !near && toMiddle !== undefined && past > AHEAD_YARDS
  const nextFrame = !ahead ? undefined : aheadFrom === undefined || Math.abs(toMiddle - aheadFrom) >= AHEAD_YARDS ? Math.round(toMiddle) : aheadFrom
  if (nextFrame !== aheadFrom && (trusted || !data.settings.zoomGreen)) setAheadFrom(nextFrame)
  if (near !== closeIn && (trusted || !data.settings.zoomGreen)) setCloseIn(near)
  const scoreChip = <ScoreChip round={round} holes={holes} idx={idx} open={score.open} onToggle={score.toggle} strokesOnly={course.parsUnchecked} />
  /** The shot in front of you, in the words the caddy says at your ball. */
  const sayShot = () => {
    const call = shotCall({ data, view, course, round, caddy, target, hasFix: Boolean(fix), quality })
    return ballCall(liveHole({ data, round, course, view, caddy, call, player, target }), {
      plan: call.plan,
      kind: advice?.kind,
      units,
      spot: greenSpot(hole.green),
      brief: data.settings.brief,
      after: manner(data.settings.persona, 'call', `${idx}:${chosen?.name ?? ''}`).after,
    })
  }
  const tracker = useShotTracker({
    round,
    idx,
    player,
    gpsOk: Boolean(player && trusted && !fix?.simulated),
    practice: Boolean(practice),
    view: hole,
    middle,
    target,
    club: chosen ?? advice?.club,
    playsLike: playsLike?.playsLike,
    onTee,
    farAway: Boolean(farAway),
    ball: { lie: ball.lie, stance: ball.stance, error: fix ? fix.accuracy / 0.9144 : undefined, advised: advice?.club?.name, weather },
    pickClub: rules,
    sayShot,
    settling: online && caddy.heightComing,
    talking: asking || voiceOpen,
    onTalk: () => {
      putOffWarming()
      primeSpeech()
      setAsking(true)
    },
    lead: scoreChip,
  })

  // Look up the height of every tee and green in this round while there's
  // signal: once per round, and again when mapping moves a spot.
  const spotsKey = JSON.stringify(holes.map((h) => [h.tee, h.green]))
  useEffect(() => {
    if (!data.settings.useElevation || rules || !online) return
    const ctl = new AbortController()
    void prefetchHoleHeights(holes, ctl.signal)
    return () => ctl.abort()
    // spotsKey stands for holes, which is a new array every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotsKey, data.settings.useElevation, rules, online])
  const mapped = Boolean(middle)
  // Only one edge of the green is mapped: say which, never call it the middle.
  const spot = greenSpot(hole.green)
  const showYards = mapped && !editing && !(denied && !practice) && !(farAway && player)
  const u = unitShort(units)
  const cardYards = hole.yards?.[round.tee]

  // Split screen, not on the hole: the card gives the yardage from the tee.
  const teeYards = split && mapped && !editing && farAway && hole.tee && middle ? { tee: hole.tee, middle } : undefined
  const waiting = !split || advice ? undefined : farAway ? 'The plan shows up when you get to the hole.' : trusted ? undefined : 'The plan shows up once GPS finds you.'
  const sidePanel = split && !rules && !editing && !(mode === 'pin') && mapped && !(denied && !practice)

  // Green View: the map closes in on the green and the pin can be moved.
  const greenView = mode === 'pin' && !editing
  const pin = round.pins?.[idx]
  const greenRead = trueMiddle(hole.green) ? readGreen((!farAway && player) || hole.tee || middle!, hole.green, hole.hazards, pin) : undefined
  // Mapping and Green View need their own controls, so they bring the cards back.
  const bare = split && hideInfo && !editing && !greenView
  const setPin = (p: LngLat | undefined) => {
    const at = p && clampPin(hole.green, p)
    update((d) => {
      const latest = d.rounds.find((r) => r.id === round.id) ?? round
      const { [idx]: _old, ...others } = latest.pins ?? {}
      const pins = at ? { ...others, [idx]: at } : others
      const { pins: _pins, ...rest } = latest
      return withRound(d, Object.keys(pins).length ? { ...rest, pins } : rest)
    })
  }
  const openGreen = () => {
    setMode('pin')
    onMenuClose?.()
  }
  const now = useNow()
  // Said once, on a tee: at this pace the light runs out first.
  const sunset = course.unplaced ? undefined : sunsetAt(course.center, round.startedAt)
  const dark = onTee && untouched && sunset && !sunsetSeen.has(round.id) ? holeAtSunset({ startedAt: round.startedAt, now, sunset, idx, holes: holes.length }) : undefined
  const conditions = {
    weather,
    off: !data.settings.useWind || rules,
    mapBearing: hole.tee && middle ? bearingBetween(hole.tee, middle) : 0,
    gps: trusted && fix && !fix.simulated ? { good: true, within: fix.accuracy / 0.9144 } : undefined,
    ageMin: weather ? Math.max(0, Math.round((now - weather.at) / 60_000)) : 0,
    units,
  }

  const setHole = (h: Hole) => {
    setUndo(hole)
    update((d) => {
      // Apply to the latest copy of the course, not the one this render saw.
      const latest = d.courses.find((c) => c.id === course.id) ?? course
      const nines = latest.nines.map((n, i) =>
        i !== nineIdx ? n : { ...n, holes: n.holes.map((x) => (x.number === h.number ? h : x)) },
      )
      return withCourse(d, { ...latest, nines, updatedAt: Date.now() })
    })
  }
  const setPoint = (kind: EditPoint, p: LngLat | undefined) => {
    if (kind === 'fairway') return setHole({ ...hole, fairway: p })
    // Placed by you now, so it's no longer just OpenStreetMap's.
    const { fromOsm: _, ...mine } = hole
    if (kind === 'tee') setHole({ ...mine, tee: p })
    else setHole({ ...mine, green: { ...hole.green, [kind]: p } as GreenPoints })
  }
  const go = (i: number) => update((d) => withRound(d, { ...(d.rounds.find((r) => r.id === round.id) ?? round), current: i }))
  // Score this hole right from the map, without switching to the Card tab.
  const setScore = (sc: HoleScore) =>
    update((d) => {
      const latest = d.rounds.find((r) => r.id === round.id) ?? round
      const scores = latest.scores.slice()
      scores[idx] = sc
      return withRound(d, { ...latest, scores })
    })
  // One tap finished the hole: on to the next one, unless the group's scores for it are still to come.
  const quickScore = (sc: HoleScore) => {
    const done = sc.strokes !== undefined && sc.putts !== undefined
    if (!done || idx === holes.length - 1 || groupWaiting(round, idx)) return setScore(sc)
    setScored({ roundId: round.id, idx, before: round.scores[idx] ?? {}, after: sc })
    update((d) => {
      const latest = d.rounds.find((r) => r.id === round.id) ?? round
      return withRound(d, { ...latest, scores: latest.scores.map((x, i) => (i === idx ? sc : x)), current: idx + 1 })
    })
  }
  const undoScored = (was: Scored) => {
    setScored(undefined)
    update((d) => {
      const latest = d.rounds.find((r) => r.id === round.id) ?? round
      return withRound(d, { ...latest, scores: latest.scores.map((x, i) => (i === was.idx ? was.before : x)), current: was.idx })
    })
  }
  const justScored = scored && scored.roundId === round.id && scored.idx === idx - 1 && round.scores[scored.idx] === scored.after ? scored : undefined
  const addHazard = (a: LngLat, b?: LngLat) => {
    const z: Hazard = { id: newId('hz'), kind: hazardKind, a }
    if (b) z.b = b
    setHole({ ...hole, hazards: [...(hole.hazards ?? []), z] })
    setDraft(undefined)
  }
  const full = (hole.hazards?.length ?? 0) >= MAX_HAZARDS
  // First tap marks one end of the hazard, the second the other end.
  const hazardPoint = (p: LngLat) => (full ? undefined : draft ? addHazard(draft, p) : setDraft(p))

  /** Your own target, kept with the shot too when you've already tapped At My Ball for it. */
  const aimAt = (p: LngLat | undefined) => {
    setTarget(p)
    if (player && trusted) update((d) => aimPending(d, round, idx + 1, player, p, middle, yardsBetween))
  }

  const onTap = (p: LngLat) => {
    if (mode === 'practice') {
      setPractice(p)
      setMode('target')
    } else if (mode === 'target') {
      aimAt(p)
    } else if (mode === 'pin') {
      setPin(p)
    } else if (mode === 'hazard') {
      hazardPoint(p)
    } else {
      setPoint(mode, p)
    }
  }

  // The number you want biggest, and the other two under it. The middle when your edge isn't mapped.
  const big = spot === 'middle' && data.settings.bigYards && hole.green[data.settings.bigYards] ? data.settings.bigYards : 'middle'
  const bigLetter = big === 'middle' ? undefined : EDGE_LETTER[big]
  const greenAt = { front: hole.green.front, middle, back: hole.green.back }
  const others = (['front', 'middle', 'back'] as const).filter((e) => e !== big)
  const bigSpot = greenAt[big]
  const label = (a?: LngLat, b?: LngLat) => (a && b ? `${displayDistance(a, b, units)}` : undefined)
  const from = player && !farAway ? player : hole.tee
  // Mapping, a practice spot and Green View all need the map back, and on the narrow screens so does an open score panel: there's no room for both.
  const bigOn = bigNumbers && mapped && !editing && !greenView && !bare && mode === 'target' && (split || !score.open)
  const gpsChip =
    practice || denied || course.unplaced ? null
    : quality === 'lost' ? <span className="pill warn">GPS lost · yardages paused</span>
    : quality === 'weak' && fix ? (
      <span className="pill warn">Weak GPS ±{Math.round(units === 'yards' ? fix.accuracy / 0.9144 : fix.accuracy)} {u}</span>
    )
    : quality === 'none' ? <span className="pill">{error ?? 'Finding GPS…'}</span>
    : null

  return (
    <div className={`${split ? (bare ? 'hole split bare' : 'hole split') : 'hole'}${bigOn ? ' big-on' : ''}`} ref={holeEl}>
      <div className="map-wrap">
        {course.unplaced ? <div className="no-map" aria-hidden="true" /> : <MapView
          holeKey={`${course.id}-${nineIdx}-${hole.number}`}
          courseCenter={course.center}
          tee={hole.tee}
          fairway={hole.fairway}
          green={hole.green}
          // Off the course, the map plays the hole from the tee, not from miles away.
          player={farAway ? undefined : player}
          playerStale={!trusted}
          target={greenView ? undefined : target}
          pin={editing ? undefined : greenView ? greenRead?.pin : pin}
          onPin={setPin}
          focus={greenView ? 'green' : editing ? 'hole' : closeIn ? 'approach' : aheadFrom !== undefined ? 'ahead' : 'hole'}
          aheadFrom={editing ? undefined : aheadFrom}
          refit={refit}
          layout={bare ? 'bare' : split ? 'split' : 'full'}
          onMoved={setMapMoved}
          aim={greenView ? (rules ? undefined : greenRead?.safe) : !editing && plan && !farAway && plan.exact && (plan.kind === 'tee' || Math.abs(plan.shift) >= 3) ? plan.at : undefined}
          landing={!editing && !greenView && data.settings.landingArea && landing ? { ring: landing.ring, own: landing.area.source === 'yours' } : undefined}
          // Hazards are drawn only while mapping and in Green View: the caddy calls them out instead.
          hazards={editing || greenView ? hole.hazards : undefined}
          flash={flash}
          draftHazard={draft && editing && mode === 'hazard' ? { id: 'draft', kind: hazardKind, a: draft } : undefined}
          imagery={data.settings.imagery}
          playerToTargetLabel={label(from, target)}
          targetToGreenLabel={label(target, middle)}
          playerToGreenLabel={player && !farAway ? (bare && trusted ? `${bigLetter ? `${bigLetter} ` : ''}${label(player, bigSpot)}` : undefined) : label(hole.tee, middle)}
          onTap={onTap}
        />}

        {bigOn && (
          <BigNumbers
            main={showYards ? dist(bigSpot) : undefined}
            edges={spot === 'middle' ? others.map((e) => ({ letter: EDGE_LETTER[e], yards: dist(greenAt[e]) })) : []}
            stale={!trusted}
            units={units}
            play={!rules && advice && !farAway ? (picked && chosen ? chosen.name : advice.label) : undefined}
          />
        )}

        <header className="hole-bar glass" ref={barEl}>
          <div className="hole-row">
          <button className="nav" disabled={idx === 0} onClick={() => go(idx - 1)} aria-label="Previous hole"><ChevronLeft /></button>
          <div className="hole-title">
            <span className="hole-num">Hole {idx + 1}</span>
            <span className="hole-meta">
              Par {hole.par}
              {cardYards ? ` · ${units === 'yards' ? cardYards : Math.round(cardYards * 0.9144)} ${u}` : ''}
            </span>
            <span className="hole-meta">{nine.name} {hole.number}</span>
          </div>
          {showYards && (
            // Distance to the middle (or the edge you picked in Settings), big, with the other two under it.
            <button
              type="button"
              className={trusted ? 'hole-dist' : 'hole-dist stale'}
              disabled={!greenRead}
              onClick={() => (greenView ? setMode('target') : openGreen())}
              aria-label={`${EDGE_NAME[spot === 'middle' ? big : spot]} ${dist(bigSpot) ?? 'unknown'}${spot === 'middle' ? others.map((e) => `, ${e} ${dist(greenAt[e]) ?? 'unknown'}`).join('') : ' only'}${pin ? `, pin ${dist(pin) ?? 'unknown'}` : ''}, in ${units}.${greenRead ? ` ${greenView ? 'Close' : 'Open'} Green View` : ''}`}
            >
              <b>{bigLetter && <i>{bigLetter}</i>}{dist(bigSpot) ?? '–'}</b>
              {spot !== 'middle' ? <span>to {spot} only</span> : (
                <span>
                  <i>{EDGE_LETTER[others[0]]}</i>{dist(greenAt[others[0]]) ?? '–'} · <i>{EDGE_LETTER[others[1]]}</i>{dist(greenAt[others[1]]) ?? '–'}
                  <span className="pin-dist"><FlagIcon size={13} />{pin ? dist(pin) ?? '–' : ''}</span>
                </span>
              )}
            </button>
          )}
          {teeYards && (
            <div className="hole-dist">
              <b>{displayDistance(teeYards.tee, teeYards.middle, units)}</b>
              <span>from the tee</span>
            </div>
          )}
          <button className="nav" disabled={idx === holes.length - 1} onClick={() => go(idx + 1)} aria-label="Next hole"><ChevronRight /></button>
          </div>
          {!editing && !(denied && !practice) && mapped && (!farAway || waiting) && !rules && (
            <div className="hole-sub">
              {waiting && <span className="waiting secondary">{waiting}</span>}
              {advice && !farAway && (
                // The caddy's pick, which opens the Caddy tab for the rest.
                <button type="button" className="advice-line" onClick={onAskCaddy}>
                  <SparkleIcon size={18} />
                  <span className="advice-text">
                    <b>{picked && chosen ? chosen.name : advice.label}</b>
                    {picked && <span className="secondary"> (your pick)</span>}
                    <span className="secondary">
                      {playsLike && !makesNoDifference(playsLike)
                        ? ` · plays ${units === 'yards' ? playsLike.playsLike : Math.round(playsLike.playsLike * 0.9144)}`
                        : ''}
                      {plan && Math.abs(plan.shift) >= 3
                        ? plan.exact
                          ? ` · aim ${units === 'yards' ? Math.abs(plan.shift) : Math.round(Math.abs(plan.shift) * 0.9144)} ${plan.shift > 0 ? 'right' : 'left'}`
                          : ` · favor ${plan.shift > 0 ? 'right' : 'left'}`
                        : ''}
                      {hazards.length > 0 ? ` · ${hazards.length} hazard${hazards.length === 1 ? '' : 's'}` : ''}
                    </span>
                  </span>
                  <span className="visually-hidden">. Open the Caddy tab for the plan and hazards.</span>
                  <ChevronRight size={16} />
                </button>
              )}
              {/* On the tee there's nothing to say. */}
              {advice && ball.lie !== 'tee' && <LiePill ball={ball} setLie={setLie} />}
            </div>
          )}
          {!editing && mapped && rules && (
            <button type="button" className="hole-sub rules-line" onClick={onAskCaddy}>
              <b>Tournament Mode</b><span className="secondary">Distances only</span><ChevronRight size={16} />
            </button>
          )}
          {!editing && !mapped && (
            <p className="hole-sub no-yards">
              {course.unplaced
                ? 'This course isn\u2019t on the map yet, so there are no yardages or club picks. Scoring works.'
                : 'This green isn\u2019t mapped, so there are no yardages or club picks. Scoring works.'}
            </p>
          )}
        </header>

        {sidePanel && (
          <SidePanel caddy={caddy} view={view} player={player} info={conditions} onCaddy={onAskCaddy} />
        )}

        <div className="status" ref={statusEl}>
          {!editing && mapped && !(denied && !practice) && <ConditionsPill info={conditions} gpsOnly={sidePanel} />}
          {!editing && !greenView && tracker.status}
          {!editing && !greenView && justScored && (
            <div className="track-pill glass" role="status">
              <span>Hole {justScored.idx + 1}: <b>{justScored.after.strokes}</b> with {justScored.after.putts === 0 ? 'no putts' : `${justScored.after.putts} putt${justScored.after.putts === 1 ? '' : 's'}`}</span>
              <button className="text-btn strong" onClick={() => undoScored(justScored)}>Undo</button>
            </div>
          )}
          {!editing && !greenView && dark && sunset && (
            <div className="track-pill glass" role="status">
              <span>Sunset is {clock(sunset)}. At your pace that’s about Hole {dark}.</span>
              <button className="circle" aria-label="Dismiss" onClick={() => { sunsetSeen.add(round.id); setSunsetPut((n) => n + 1) }}><CloseIcon size={14} /></button>
            </div>
          )}
          {!editing && teeOf !== undefined && (
            <div className="track-pill glass" role="status">
              <span>At Hole {teeOf + 1}’s tee?{!nextTee || round.scores[idx]?.strokes ? '' : ` Hole ${idx + 1} has no score.`}</span>
              <button className="text-btn strong" onClick={() => go(teeOf)}>Go to Hole {teeOf + 1}</button>
              <button className="circle" aria-label={`Stay on Hole ${idx + 1}`} onClick={() => setStayed(idx)}><CloseIcon size={14} /></button>
            </div>
          )}
          {/* About the map itself, so on the split screen these stay over it. */}
          <div className="map-pills">
            {split && !editing && !greenView && (
              <button className="pill" onClick={() => setHideInfo(!hideInfo)}>{hideInfo ? 'Show Info' : 'Hide Info'}</button>
            )}
            {bigOn && <button className="pill" onClick={() => setBigNumbers(false)}>Show Map</button>}
            {mapMoved && !editing && !bigOn && (
              <button className="pill" onClick={() => setRefit(refit + 1)}>{greenView ? 'Fit Green' : 'Fit Hole'}</button>
            )}
            {practice && (
              <button className="pill warn" onClick={() => setPractice(null)}>Practice spot · tap for GPS</button>
            )}
            {mode === 'practice' && <span className="pill accent">Tap where you're standing</span>}
            {editing && mode === 'hazard' && (
              <span className="pill accent" role="status" aria-live="polite">
                {full
                  ? `${MAX_HAZARDS} hazards is the most for one hole`
                  : draft
                    ? 'Now tap the other end, or tap One Spot'
                    : `Tap one end of the ${HAZARD_NAMES[hazardKind].toLowerCase()}`}
              </span>
            )}
            {target && !editing && !greenView && (
              <button className="pill" onClick={() => aimAt(undefined)}>Clear target <CloseIcon size={12} /></button>
            )}
          </div>
          {gpsChip}
          {!online && <span className="pill">{gpsChip || !mapped ? 'No signal' : `No signal · yardages still work${rules || !data.settings.useWind ? '' : weather ? ', wind may be old' : ', wind isn\u2019t counted'}`}</span>}
          {awake && !screenOn && <span className="pill">Screen may sleep</span>}
        </div>

        {/* On a mapped hole these tuck behind the menu button (upright phone): rarely needed mid-round. */}
        {!course.unplaced && <div className={mapped && !editing && mode !== 'practice' ? 'tools tuck' : 'tools'}>
          <button
            className="glass circle"
            onClick={() => {
              putOffWarming()
              setVoiceOpen(true)
              onMenuClose?.()
            }}
            aria-label="Voice note for the Caddy Log"
          ><NoteIcon size={22} /></button>
          {mapped && !editing && (
            <button
              className={bigNumbers ? 'glass circle on' : 'glass circle'}
              onClick={() => {
                setBigNumbers(!bigNumbers)
                onMenuClose?.()
              }}
              aria-label="Big numbers instead of the map, to read from the cart"
              aria-pressed={bigNumbers}
            ><BigNumbersIcon /></button>
          )}
          <button
            className={mode === 'practice' ? 'glass circle on' : 'glass circle'}
            onClick={() => {
              setMode(mode === 'practice' ? 'target' : 'practice')
              onMenuClose?.()
            }}
            aria-label="Practice spot: pretend you're standing somewhere"
            aria-pressed={mode === 'practice'}
          ><PinIcon /></button>
          <button
            className={editing ? 'glass circle on' : 'glass circle'}
            onClick={() => {
              setEditing(!editing)
              setDraft(undefined)
              setMode(editing ? 'target' : mapped ? 'target' : hole.tee ? 'front' : 'tee')
              onMenuClose?.()
            }}
            aria-label="Map this hole"
            aria-pressed={editing}
          ><PencilIcon /></button>
        </div>}

        <div ref={sheetEl} className="sheet glass">
          {denied && !practice && !course.unplaced ? (
            <>
              <p><b>Location is off for this app.</b> Yardages need it.</p>
              <p className="footnote">
                On iPhone: Settings › Privacy &amp; Security › Location Services. Turn it on, then set
                <b> Safari Websites</b> (or Caddy, if you added it to your Home Screen) to <b>While Using</b>{' '}
                with Precise Location on. Then come back and tap Try Again.
              </p>
              <div className="btn-row">
                <button className="btn-filled" onClick={retry}>Try Again</button>
                <button className="btn-tinted" onClick={() => setMode('practice')}>Practice Spot</button>
              </div>
            </>
          ) : editing ? (
            <EditPanel
              hole={hole}
              mode={mode}
              setMode={(m) => {
                // Leaving the hazards: a half-placed one goes too.
                if (m !== 'hazard') setDraft(undefined)
                setMode(m)
              }}
              canUseGps={Boolean(fix && !fix.simulated && trusted)}
              useGps={(k) => fix && setPoint(k, fix.position)}
              clear={(k) => setPoint(k, undefined)}
              hazardKind={hazardKind}
              setHazardKind={(k) => { setHazardKind(k); setMode('hazard') }}
              full={full}
              draft={Boolean(draft)}
              hazardGps={() => fix && hazardPoint(fix.position)}
              finishDraft={() => draft && addHazard(draft)}
              removeHazard={(id) => setHole({ ...hole, hazards: (hole.hazards ?? []).filter((z) => z.id !== id) })}
              canUndo={Boolean(undo) || Boolean(draft && mode === 'hazard')}
              undo={() => {
                if (draft && mode === 'hazard') return setDraft(undefined)
                if (!undo) return
                const prev = undo
                setHole(prev)
                setUndo(undefined)
              }}
              done={() => {
                // One tap and then Done: keep it as a single spot.
                if (draft && mode === 'hazard') addHazard(draft)
                setEditing(false)
                setMode('target')
                setDraft(undefined)
              }}
            />
          ) : greenView && greenRead ? (
            <GreenPanel
              rules={rules}
              read={greenRead}
              toPin={player && trusted && !farAway ? yardsBetween(player, greenRead.pin) : undefined}
              units={units}
              onReset={() => setPin(undefined)}
              onDone={() => setMode('target')}
            />
          ) : (
            <>
              <ResetCard round={round} holes={holes} idx={idx} compact />
              {score.open && (
                <ScorePanel
                  hole={hole}
                  idx={idx}
                  score={round.scores[idx] ?? {}}
                  onChange={setScore}
                  onQuick={quickScore}
                  onCard={onCard}
                  onNext={idx < holes.length - 1 ? () => go(idx + 1) : undefined}
                  hint={hint}
                  more={round.group?.length ? <GroupScores round={round} idx={idx} hole={hole} holes={holes} compact /> : undefined}
                />
              )}
              {mapped ? tracker.row : (
                <div className="track-row">
                  {scoreChip}
                  {course.unplaced ? (
                    <button className="btn-tinted ball-btn" onClick={() => onCourses(course.id)}>Find Course</button>
                  ) : (
                    <button className="btn-filled ball-btn" onClick={() => { setEditing(true); setMode(hole.tee ? 'front' : 'tee') }}>
                      Map This Hole
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {asking && <AskSheet round={round} course={course} view={view} caddy={caddy} listenNow onClose={() => setAsking(false)} />}
          {voiceOpen && (
            <VoiceNoteSheet
              round={round}
              course={course}
              hole={idx + 1}
              par={hole.par}
              onTee={onTee}
              shot={noteShot}
              club={chosen?.name ?? advice?.club?.name}
              onType={() => { setVoiceOpen(false); setLogOpen(true) }}
              onClose={() => setVoiceOpen(false)}
            />
          )}
          {logOpen && (
            <CaddyLogSheet
              round={round}
              course={course}
              hole={idx + 1}
              par={hole.par}
              defaults={{
                club: chosen?.name ?? advice?.club?.name,
                plan: farAway ? undefined : planWords(chosen?.name ?? advice?.club?.name, trusted ? plan : undefined, units, Boolean(target)),
                onTee,
                shot: noteShot,
              }}
              onClose={() => setLogOpen(false)}
            />
          )}
        </div>
      </div>
    </div>
  )
}

const HAZARD_KINDS: HazardKind[] = ['water', 'bunker', 'trees', 'ob']
const SHORT_NAMES: Record<HazardKind, string> = { water: 'Water', bunker: 'Bunker', trees: 'Trees', ob: 'OB' }

function EditPanel(props: {
  hole: Hole
  mode: TapMode
  setMode: (m: TapMode) => void
  canUseGps: boolean
  useGps: (k: EditPoint) => void
  clear: (k: EditPoint) => void
  hazardKind: HazardKind
  setHazardKind: (k: HazardKind) => void
  full: boolean
  draft: boolean
  hazardGps: () => void
  finishDraft: () => void
  removeHazard: (id: string) => void
  canUndo: boolean
  undo: () => void
  done: () => void
}) {
  const { hole, mode } = props
  const kinds: EditPoint[] = ['tee', 'fairway', 'front', 'middle', 'back']
  const isSet = (k: EditPoint) => (k === 'tee' ? hole.tee : k === 'fairway' ? hole.fairway : hole.green[k])
  const editing = kinds.includes(mode as EditPoint) ? (mode as EditPoint) : undefined
  const hazards = mode === 'hazard'
  const count = (k: HazardKind) => (hole.hazards ?? []).filter((z) => z.kind === k).length
  return (
    <>
      <div className="segmented" role="group" aria-label="What to map">
        <button type="button" aria-pressed={!hazards} onClick={() => props.setMode(hole.tee ? 'front' : 'tee')}>Tee &amp; Green</button>
        <button type="button" aria-pressed={hazards} onClick={() => props.setHazardKind(props.hazardKind)}>
          Hazards{hole.hazards?.length ? ` (${hole.hazards.length})` : ''}
        </button>
      </div>
      {hazards ? (
        <>
          <div className="segmented" role="group" aria-label="Kind of hazard">
            {HAZARD_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={props.hazardKind === k} onClick={() => props.setHazardKind(k)}>
                <i className={`hz hz-${k}`} aria-hidden="true" /> {SHORT_NAMES[k]}
              </button>
            ))}
          </div>
          {!hole.hazards?.length && (
            <p className="footnote">
              Water or a bunker beside the fairway: tap where it starts and where it ends. A creek across it: tap
              its near bank and far bank on your line, or each end. One bunker or tree: tap it once, then One Spot.
            </p>
          )}
          {(hole.hazards?.length ?? 0) > 0 && (
            <div className="hazard-list">
              {(hole.hazards ?? []).map((z, i) => {
                const n = (hole.hazards ?? []).slice(0, i + 1).filter((x) => x.kind === z.kind).length
                return (
                  <span key={z.id} className="hazard-chip">
                    <i className={`hz hz-${z.kind}`} aria-hidden="true" /> {SHORT_NAMES[z.kind]}{count(z.kind) > 1 ? ` ${n}` : ''}
                    <button aria-label={`Remove ${HAZARD_NAMES[z.kind]}${count(z.kind) > 1 ? ` ${n}` : ''}`} onClick={() => props.removeHazard(z.id)}>
                      <CloseIcon size={12} />
                    </button>
                  </span>
                )
              })}
            </div>
          )}
          <div className="btn-row sticky">
            <button className="btn-tinted" disabled={!props.canUseGps || props.full} onClick={props.hazardGps}>Use GPS</button>
            <button className="btn-tinted" disabled={!props.draft} onClick={props.finishDraft}>One Spot</button>
            <button className="btn-tinted" disabled={!props.canUndo} onClick={props.undo}>Undo</button>
            <button className="btn-filled" onClick={props.done}>Done</button>
          </div>
        </>
      ) : (
        <>
          <p className="footnote">
            Pick a spot, then tap it on the map, or stand on it and tap Use GPS. Middle is optional:
            without it the app uses halfway between front and back. Fairway is optional too: on a
            dogleg, tap where you like your tee shot to finish and the caddy aims there.
          </p>
          <div className="segmented" role="group" aria-label="Spot to place">
            {kinds.map((k) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => props.setMode(k)}>
                {isSet(k) ? '✓ ' : ''}{k[0].toUpperCase() + k.slice(1)}
              </button>
            ))}
          </div>
          <div className="btn-row">
            <button className="btn-tinted" disabled={!editing || !props.canUseGps} onClick={() => editing && props.useGps(editing)}>Use GPS</button>
            <button className="btn-tinted" disabled={!editing || !isSet(editing)} onClick={() => editing && props.clear(editing)}>Clear</button>
            <button className="btn-tinted" disabled={!props.canUndo} onClick={props.undo}>Undo</button>
            <button className="btn-filled" onClick={props.done}>Done</button>
          </div>
        </>
      )}
    </>
  )
}
