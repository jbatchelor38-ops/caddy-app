import { useEffect, useMemo, useState } from 'react'
import type { Course, GreenPoints, Hole, LngLat, Round } from '../domain/types'
import { displayDistance, greenMiddle, yardsBetween } from '../geo/geo'
import { createScreenAwake } from '../platform/wakeLock'
import { newId, withCourse, withRound } from '../state/helpers'
import { useLive } from '../state/live'
import { BackupNudge } from './Backup'
import { FAR_AWAY_YARDS, holeView, nineChoices } from '../state/round'
import { prefetchHoleHeights, useCaddy } from '../state/useCaddy'
import { markShot, pendingShot } from '../state/game'
import { makesNoDifference } from '../domain/playsLike'
import { useStore } from '../state/store'
import { awayText, unitShort } from './format'
import { ChevronLeft, ChevronRight, CloseIcon, PencilIcon, PinIcon, SparkleIcon } from './icons'
import { MapView } from './MapView'

type EditPoint = 'tee' | 'front' | 'middle' | 'back'
type TapMode = 'target' | 'practice' | EditPoint

const screenAwake = createScreenAwake()

export function HoleScreen({ onAskCaddy, onCourses }: { onAskCaddy: () => void; onCourses: () => void }) {
  const { data } = useStore()
  const round = data.rounds.find((r) => r.id === data.activeRoundId && !r.finishedAt)
  const course = round && data.courses.find((c) => c.id === round.courseId)
  if (!round || !course) return <StartRound onCourses={onCourses} />
  return <HoleView round={round} course={course} onAskCaddy={onAskCaddy} />
}

function StartRound({ onCourses }: { onCourses: () => void }) {
  const { data, update } = useStore()
  const [courseId, setCourseId] = useState(data.courses[0]?.id ?? '')
  const course = data.courses.find((c) => c.id === courseId)
  // Start with the length of the last round played.
  const [length, setLength] = useState<9 | 18>(data.rounds[0]?.nineOrder.length === 1 ? 9 : 18)
  const [order, setOrder] = useState('0,1')
  const [tee, setTee] = useState(course?.tees[1] ?? course?.tees[0] ?? '')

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
    update((d) => ({ ...d, rounds: [round, ...d.rounds], activeRoundId: round.id }))
  }

  return (
    <div className="page">
      <header className="page-head">
        <span className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
        <h1 className="large-title">New Round</h1>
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
      <div className="group">
        <label className="row-item">
          <span>Course</span>
          <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            {data.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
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
      </div>
      <button className="btn-filled" onClick={start}>Start Round</button>
      <p className="footnote">
        A hole that isn't mapped yet shows a button to map it. Map it from home by tapping the
        satellite photo, or on the course by standing on the spot.
      </p>
      <div className="group">
        <button className="row-item link" onClick={onCourses}>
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
  const [screenOn, setScreenOn] = useState(true)

  // A target belongs to one hole: drop it when the hole changes.
  if (shownHole !== idx) {
    setShownHole(idx)
    setTarget(undefined)
    setUndo(undefined)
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
  const { advice, farAway, playsLike } = useCaddy(view)
  const pending = pendingShot(data, round, idx + 1)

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
    else setHole({ ...hole, green: { ...hole.green, [kind]: p } as GreenPoints })
  }
  const go = (i: number) => update((d) => withRound(d, { ...round, current: i }))

  const onTap = (p: LngLat) => {
    if (mode === 'practice') {
      setPractice(p)
      setMode('target')
    } else if (mode === 'target') {
      setTarget(p)
    } else {
      setPoint(mode, p)
    }
  }

  const label = (a?: LngLat, b?: LngLat) => (a && b ? `${displayDistance(a, b, units)}` : undefined)
  const from = player ?? hole.tee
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
          green={hole.green}
          player={player}
          playerStale={!trusted}
          target={target}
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
          {mode === 'practice' && <span className="pill accent">Tap where you're standing</span>}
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
              setMode={setMode}
              canUseGps={Boolean(fix && !fix.simulated && trusted)}
              useGps={(k) => fix && setPoint(k, fix.position)}
              clear={(k) => setPoint(k, undefined)}
              canUndo={Boolean(undo)}
              undo={() => {
                if (!undo) return
                const prev = undo
                setHole(prev)
                setUndo(undefined)
              }}
              done={() => {
                setEditing(false)
                setMode('target')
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
                  <span>You're away from this hole. Yardages show when you're within {units === 'yards' ? `${FAR_AWAY_YARDS} yd` : `${Math.round(FAR_AWAY_YARDS * 0.9144)} m`}.</span>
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
                  <SparkleIcon size={18} /> <b>{advice.label}</b>
                  <span className="secondary">
                    {playsLike && !makesNoDifference(playsLike)
                      ? ` · plays like ${units === 'yards' ? playsLike.playsLike : Math.round(playsLike.playsLike * 0.9144)} ${u}`
                      : ''}
                    {target ? ' to your target' : ' to the middle'}
                  </span>
                </p>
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
              <button className="btn-filled" onClick={onAskCaddy}><SparkleIcon size={20} /> Ask Caddy</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function EditPanel(props: {
  hole: Hole
  mode: TapMode
  setMode: (m: TapMode) => void
  canUseGps: boolean
  useGps: (k: EditPoint) => void
  clear: (k: EditPoint) => void
  canUndo: boolean
  undo: () => void
  done: () => void
}) {
  const { hole, mode } = props
  const kinds: EditPoint[] = ['tee', 'front', 'middle', 'back']
  const isSet = (k: EditPoint) => (k === 'tee' ? hole.tee : hole.green[k])
  const editing = kinds.includes(mode as EditPoint) ? (mode as EditPoint) : undefined
  return (
    <>
      <p className="footnote">
        Pick a spot, then tap it on the map, or stand on it and tap Use GPS. Middle is optional:
        without it the app uses halfway between front and back.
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
  )
}
