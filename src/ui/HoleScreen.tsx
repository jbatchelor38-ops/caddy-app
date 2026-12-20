import { useEffect, useMemo, useState } from 'react'
import type { Course, GreenPoints, Hazard, HazardKind, Hole, HoleScore, LngLat, Round } from '../domain/types'
import { HAZARD_NAMES, hazardLabel } from '../domain/strategy'
import { displayDistance, greenMiddle, yardsBetween } from '../geo/geo'
import { useOnline } from '../platform/network'
import { createScreenAwake } from '../platform/wakeLock'
import { newId, withCourse, withRound } from '../state/helpers'
import { MAX_HAZARDS } from '../state/data'
import { useLive } from '../state/live'
import { BackupNudge, RestoreMapsCard } from './Backup'
import { FAR_AWAY_YARDS, holeView, nineChoices } from '../state/round'
import { prefetchHoleHeights, useCaddy } from '../state/useCaddy'
import { lastFinished, markShot, pendingShot } from '../state/game'
import { makesNoDifference } from '../domain/playsLike'
import { useStore } from '../state/store'
import { awayText, planWords, unitShort } from './format'
import { ChevronLeft, ChevronRight, CloseIcon, NoteIcon, PencilIcon, PinIcon, SparkleIcon } from './icons'
import { CaddyLogSheet } from './CaddyLog'
import { GroupScores, GroupSetup } from './GroupScores'
import { newPlayer } from '../state/log'
import { GamePlan, PlanBoundary } from './GamePlan'
import { LastShot } from './LastShot'
import { MapView } from './MapView'
import { ResetCard } from './ResetCard'
import { LearnMore } from './LearnMore'
import { ScoreEntry } from './ScoreEntry'

type EditPoint = 'tee' | 'fairway' | 'front' | 'middle' | 'back'
type TapMode = 'target' | 'practice' | 'hazard' | EditPoint

const screenAwake = createScreenAwake()

export function HoleScreen({ onAskCaddy, onCourses }: { onAskCaddy: () => void; onCourses: (courseId?: string) => void }) {
  const { data } = useStore()
  const round = data.rounds.find((r) => r.id === data.activeRoundId && !r.finishedAt)
  const course = round && data.courses.find((c) => c.id === round.courseId)
  if (!round || !course) return <StartRound onCourses={onCourses} />
  return <HoleView round={round} course={course} onAskCaddy={onAskCaddy} />
}

function StartRound({ onCourses }: { onCourses: (courseId?: string) => void }) {
  const { data, update } = useStore()
  const [courseId, setCourseId] = useState(data.courses[0]?.id ?? '')
  const course = data.courses.find((c) => c.id === courseId)
  // Start with the length of the last round played.
  const [length, setLength] = useState<9 | 18>(data.rounds[0]?.nineOrder.length === 1 ? 9 : 18)
  const [order, setOrder] = useState('0,1')
  const [tee, setTee] = useState(course?.tees[1] ?? course?.tees[0] ?? '')
  const [showPlan, setShowPlan] = useState(false)
  const [players, setPlayers] = useState<string[]>([])

  const orders = useMemo(() => {
    if (!course) return []
    const n = course.nines.map((x) => x.name)
    return nineChoices(n)
  }, [course])

  if (!course) return <div className="page"><p>Add a course first.</p></div>
  // A one-nine course has no 18-hole choice.
  const has18 = orders.some((o) => o.group === 18)
  const holesCount = has18 ? length : 9
  const shown = orders.filter((o) => o.group === holesCount)
  const orderValue = shown.some((o) => o.v === order) ? order : (shown[0]?.v ?? '0')

  if (showPlan) {
    return (
      <PlanBoundary onBack={() => setShowPlan(false)}>
        <GamePlan course={course} nineOrder={orderValue.split(',').map(Number)} tee={tee} onBack={() => setShowPlan(false)} backLabel="New Round" />
      </PlanBoundary>
    )
  }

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
    if (players.length) round.group = players.map((n) => newPlayer(n, round.scores.length))
    update((d) => ({ ...d, rounds: [round, ...d.rounds], activeRoundId: round.id }))
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="head-art-row">
          <div className="stack head-art-text">
            <h1 className="large-title">New Round</h1>
            <span className="secondary">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
          </div>
          {/* Photo of a ball on the green at sunset: decoration only. */}
          <img className="head-art" src={`${import.meta.env.BASE_URL}tee-shot.webp`} alt="" width={150} height={78} />
        </div>
        {has18 && (
          <div className="segmented compact head-seg" role="group" aria-label="Number of holes">
            {([18, 9] as const).map((n) => (
              <button key={n} type="button" aria-pressed={holesCount === n} onClick={() => setLength(n)}>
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
          <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            {data.courses.filter((c) => !c.unplaced).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            {data.courses.some((c) => c.unplaced) && (
              <optgroup label="Not on the map yet">
                {data.courses.filter((c) => c.unplaced).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            )}
          </select>
        </label>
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
        {!course.unplaced && (
          <button className="row-item link" onClick={() => setShowPlan(true)}>
            <span>Preview Game Plan</span>
            <ChevronRight size={16} />
          </button>
        )}
      </div>
      {!course.unplaced && <GroupSetup names={players} setNames={setPlayers} />}
      {course.unplaced ? (
        <>
          <button className="btn-filled" onClick={() => onCourses(course.id)}>Find Course on the Map</button>
          <p className="footnote">
            This course came from your 18Birdies rounds. Find it on the map once, and then you can map its greens
            and play it here.
          </p>
        </>
      ) : (
        <button className="btn-filled" onClick={start}>Start Round</button>
      )}
      {course.parsUnchecked && !course.unplaced && (
        <p className="footnote warn">The pars here are stand-ins. Check them in Courses &amp; Settings so the caddy plays each hole right.</p>
      )}
      <LearnMore short="Holes that aren't mapped yet show a Map This Hole button.">
        Map one from home by tapping the satellite photo, or on the course by standing on the spot.
      </LearnMore>
      <div className="group">
        <button className="row-item link" onClick={() => onCourses()}>
          <span>Courses &amp; Settings</span>
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

function HoleView({ round, course, onAskCaddy }: { round: Round; course: Course; onAskCaddy: () => void }) {
  const { data, update } = useStore()
  const { loc, target, setTarget } = useLive()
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
  const [logOpen, setLogOpen] = useState(false)

  // A target belongs to one hole: drop it when the hole changes.
  if (shownHole !== idx) {
    setShownHole(idx)
    setFlash(undefined)
    setTarget(undefined)
    setUndo(undefined)
    setDraft(undefined)
  }

  useEffect(() => {
    if (!data.settings.keepScreenOn) return
    screenAwake.enable(setScreenOn)
    return () => screenAwake.disable()
  }, [data.settings.keepScreenOn])

  const trusted = quality === 'good'
  const player = fix?.position
  const middle = greenMiddle(hole.green)
  const dist = (p?: LngLat) => (player && p ? displayDistance(player, p, units) : undefined)
  const { advice, farAway, playsLike, plan, hazards, chosen, picked, onTee } = useCaddy(view)
  const pending = pendingShot(data, round, idx + 1)
  const finished = pending ? undefined : lastFinished(data, round, idx + 1)

  // Look up the height of every tee and green in this round while there's
  // signal: once per round, and again when mapping moves a spot.
  const spotsKey = JSON.stringify(holes.map((h) => [h.tee, h.green]))
  useEffect(() => {
    if (!data.settings.useElevation) return
    const ctl = new AbortController()
    void prefetchHoleHeights(holes, ctl.signal)
    return () => ctl.abort()
    // spotsKey stands for holes, which is a new array every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotsKey, data.settings.useElevation])
  const mapped = Boolean(middle)
  const u = unitShort(units)
  const cardYards = hole.yards?.[round.tee]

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
    if (kind === 'tee') setHole({ ...hole, tee: p })
    else if (kind === 'fairway') setHole({ ...hole, fairway: p })
    else setHole({ ...hole, green: { ...hole.green, [kind]: p } as GreenPoints })
  }
  const go = (i: number) => update((d) => withRound(d, { ...round, current: i }))
  // Score this hole right from the map, without switching to the Card tab.
  const setScore = (sc: HoleScore) =>
    update((d) => {
      const latest = d.rounds.find((r) => r.id === round.id) ?? round
      const scores = latest.scores.slice()
      scores[idx] = sc
      return withRound(d, { ...latest, scores })
    })
  const addHazard = (a: LngLat, b?: LngLat) => {
    const z: Hazard = { id: newId('hz'), kind: hazardKind, a }
    if (b) z.b = b
    setHole({ ...hole, hazards: [...(hole.hazards ?? []), z] })
    setDraft(undefined)
  }
  const full = (hole.hazards?.length ?? 0) >= MAX_HAZARDS
  // First tap marks one end of the hazard, the second the other end.
  const hazardPoint = (p: LngLat) => (full ? undefined : draft ? addHazard(draft, p) : setDraft(p))

  const onTap = (p: LngLat) => {
    if (mode === 'practice') {
      setPractice(p)
      setMode('target')
    } else if (mode === 'target') {
      setTarget(p)
    } else if (mode === 'hazard') {
      hazardPoint(p)
    } else {
      setPoint(mode, p)
    }
  }

  const label = (a?: LngLat, b?: LngLat) => (a && b ? `${displayDistance(a, b, units)}` : undefined)
  const from = player ?? hole.tee
  const online = useOnline()
  const gpsChip =
    practice || denied ? null
    : quality === 'lost' ? <span className="pill warn">GPS lost · yardages paused</span>
    : quality === 'weak' && fix ? (
      <span className="pill warn">Weak GPS ±{Math.round(units === 'yards' ? fix.accuracy / 0.9144 : fix.accuracy)} {u}</span>
    )
    : quality === 'none' ? <span className="pill">{error ?? 'Finding GPS…'}</span>
    : null

  return (
    <div className="hole">
      <div className="map-wrap">
        <MapView
          holeKey={`${course.id}-${nineIdx}-${hole.number}`}
          courseCenter={course.center}
          tee={hole.tee}
          fairway={hole.fairway}
          green={hole.green}
          player={player}
          playerStale={!trusted}
          target={target}
          aim={!editing && plan && !farAway && plan.exact && (plan.kind === 'tee' || Math.abs(plan.shift) >= 3) ? plan.at : undefined}
          hazards={hole.hazards}
          flash={flash}
          draftHazard={draft && editing && mode === 'hazard' ? { id: 'draft', kind: hazardKind, a: draft } : undefined}
          imagery={data.settings.imagery}
          playerToTargetLabel={label(from, target)}
          targetToGreenLabel={label(target, middle)}
          playerToGreenLabel={player ? undefined : label(hole.tee, middle)}
          onTap={onTap}
        />

        <header className="hole-bar glass">
          <button className="nav" disabled={idx === 0} onClick={() => go(idx - 1)} aria-label="Previous hole"><ChevronLeft /></button>
          <div className="hole-title">
            <span className="hole-num">Hole {idx + 1}</span>
            <span className="hole-meta">
              {nine.name} {hole.number} · Par {hole.par}
              {cardYards ? `, ${units === 'yards' ? cardYards : Math.round(cardYards * 0.9144)} ${u}` : ''}
            </span>
          </div>
          <button className="nav" disabled={idx === holes.length - 1} onClick={() => go(idx + 1)} aria-label="Next hole"><ChevronRight /></button>
        </header>

        <div className="status">
          {practice && (
            <button className="pill warn" onClick={() => setPractice(null)}>Practice spot · tap for GPS</button>
          )}
          {gpsChip}
          {!online && <span className="pill">{gpsChip || !mapped ? 'No signal' : 'No signal · yardages still work, wind may be old'}</span>}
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
          {data.settings.keepScreenOn && !screenOn && <span className="pill">Screen may sleep</span>}
          {target && !editing && (
            <button className="pill" onClick={() => setTarget(undefined)}>Clear target <CloseIcon size={12} /></button>
          )}
        </div>

        <div className="tools">
          <button
            className={mode === 'practice' ? 'glass circle on' : 'glass circle'}
            onClick={() => setMode(mode === 'practice' ? 'target' : 'practice')}
            aria-label="Practice spot: pretend you're standing somewhere"
            aria-pressed={mode === 'practice'}
          ><PinIcon /></button>
          <button
            className={editing ? 'glass circle on' : 'glass circle'}
            onClick={() => {
              setEditing(!editing)
              setDraft(undefined)
              setMode(editing ? 'target' : mapped ? 'target' : hole.tee ? 'front' : 'tee')
            }}
            aria-label="Map this hole"
            aria-pressed={editing}
          ><PencilIcon /></button>
        </div>

        <div className="sheet glass">
          <div className="grabber" aria-hidden="true" />
          {denied && !practice ? (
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
          ) : !mapped ? (
            <>
              <p className="sheet-msg">This hole isn't mapped yet.</p>
              <button className="btn-filled" onClick={() => { setEditing(true); setMode(hole.tee ? 'front' : 'tee') }}>
                Map This Hole
              </button>
            </>
          ) : (
            <>
              {farAway && player && middle ? (
                // Miles from the green isn't a yardage: say how far, without the big numbers.
                <div className="away" role="status">
                  <b>{awayText(player, middle, units)}</b>
                  <span>Yardages show within {units === 'yards' ? `${FAR_AWAY_YARDS} yd` : `${Math.round(FAR_AWAY_YARDS * 0.9144)} m`} of the green.</span>
                </div>
              ) : (
                <div className={trusted ? 'yardages' : 'yardages stale'} aria-label={`Distances to the green, in ${units}`}>
                  <div className="yd side"><b>{dist(hole.green.front) ?? '–'}</b><span>Front</span></div>
                  <div className="yd main"><b>{dist(middle) ?? '–'}</b><span>Middle</span></div>
                  <div className="yd side"><b>{dist(hole.green.back) ?? '–'}</b><span>Back</span></div>
                </div>
              )}
              {advice && (
                <p className="advice-line">
                  <SparkleIcon size={18} /> <b>{picked && chosen ? chosen.name : advice.label}</b>
                  {picked && <span className="secondary"> (your pick)</span>}
                  <span className="secondary">
                    {playsLike && !makesNoDifference(playsLike)
                      ? ` · plays like ${units === 'yards' ? playsLike.playsLike : Math.round(playsLike.playsLike * 0.9144)} ${u}`
                      : ''}
                    {target ? ' to your target' : ' to the middle'}
                    {plan && Math.abs(plan.shift) >= 3
                      ? plan.exact
                        ? ` · aim ${units === 'yards' ? Math.abs(plan.shift) : Math.round(Math.abs(plan.shift) * 0.9144)} ${u} ${plan.shift > 0 ? 'right' : 'left'}`
                        : ` · favor the ${plan.shift > 0 ? 'right' : 'left'}`
                      : ''}
                  </span>
                </p>
              )}
              {hazards.length > 0 && (
                <div className="hazard-line">
                  {hazards.slice(0, 2).map((r) => {
                    const n = (y: number) => (units === 'yards' ? Math.round(y) : Math.round(y * 0.9144))
                    const reach = n(r.reachPlays ?? r.reach)
                    const clear = n(r.clearPlays ?? r.clear)
                    return (
                      <button
                        key={r.hazard.id}
                        type="button"
                        className="hazard-tap"
                        onClick={() => setFlash((f) => ({ id: r.hazard.id, n: (f?.n ?? 0) + 1 }))}
                      >
                        <i className={`hz hz-${r.hazard.kind}`} aria-hidden="true" /> {hazardLabel(r)}{' '}
                        {r.side === 'across' ? (
                          <><b>{reach}–{clear}</b> {u}<span className="visually-hidden"> to reach, then to clear</span></>
                        ) : r.spot ? (
                          <><b>{reach}</b> {u}</>
                        ) : r.alongside ? (
                          <>to <b>{n(r.clear)}</b> {u}</>
                        ) : (
                          <><b>{reach}–{n(r.clear)}</b> {u}<span className="visually-hidden"> where it starts and ends</span></>
                        )}
                        <span className="visually-hidden">. Tap to show it on the map.</span>
                      </button>
                    )
                  })}
                  {hazards.length > 2 && (
                    <button className="link-btn" onClick={onAskCaddy}>+{hazards.length - 2} more on the Caddy tab</button>
                  )}
                </div>
              )}
              {pending && (() => {
                const canMark = Boolean(player && trusted && !fix?.simulated && yardsBetween(pending.from, player) >= 5)
                return (
                  <div className="pending-shot">
                    <span className="small">
                      Your {pending.clubName}
                      {player && trusted && !fix?.simulated ? `: ${dist(pending.from) ?? '–'} ${u} from where you hit` : ''}
                    </span>
                    <button
                      className="btn-small"
                      disabled={!canMark}
                      onClick={() => player && canMark && update((d) => markShot(d, pending.id, player))}
                    >{canMark ? "Ball's Here" : fix?.simulated ? 'Needs GPS' : 'Walk to your ball'}</button>
                  </div>
                )
              })()}
              {finished && <LastShot shot={finished} units={units} />}
            </>
          )}
          {!editing && !(denied && !practice) && <ResetCard round={round} holes={holes} idx={idx} compact />}
          {!editing && !(denied && !practice) && (
            <div className="sheet-score">
              <ScoreEntry
                key={idx}
                hole={hole}
                score={round.scores[idx] ?? {}}
                onChange={setScore}
                compact
                extra={
                  <span className="score-actions">
                    <button className="btn-pill ask-pill" onClick={onAskCaddy}><SparkleIcon size={18} /> Ask Caddy</button>
                    <button className="btn-pill log-pill" onClick={() => setLogOpen(true)} aria-label="Caddy Log: note what this shot really did"><NoteIcon size={18} /> Log</button>
                  </span>
                }
                more={<GroupScores round={round} idx={idx} hole={hole} holes={holes} compact />}
              />
            </div>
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
                shot: pending ?? finished,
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
