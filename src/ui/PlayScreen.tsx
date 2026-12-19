import { useEffect, useMemo, useState } from 'react'
import { suggestClub } from '../domain/bag'
import { roundHoles } from '../domain/scoring'
import type { Course, FairwayResult, GreenPoints, Hole, HoleScore, LngLat, Round } from '../domain/types'
import { displayDistance, greenMiddle, yardsBetween } from '../geo/geo'
import { createScreenAwake } from '../platform/wakeLock'
import { newId, useStore, withCourse, withRound } from '../state/store'
import { useLocation } from '../state/useLocation'
import { unitShort } from './format'
import { MapView } from './MapView'

type EditPoint = 'tee' | 'front' | 'middle' | 'back'
type TapMode = 'target' | 'practice' | EditPoint

const screenAwake = createScreenAwake()

export function PlayScreen() {
  const { data } = useStore()
  const round = data.rounds.find((r) => r.id === data.activeRoundId && !r.finishedAt)
  const course = round && data.courses.find((c) => c.id === round.courseId)
  if (!round || !course) return <StartRound />
  return <HoleView round={round} course={course} />
}

function StartRound() {
  const { data, update } = useStore()
  const [courseId, setCourseId] = useState(data.courses[0]?.id ?? '')
  const course = data.courses.find((c) => c.id === courseId)
  const [order, setOrder] = useState('0,1')
  const [tee, setTee] = useState(course?.tees[1] ?? course?.tees[0] ?? '')

  const orders = useMemo(() => {
    if (!course) return []
    const n = course.nines.map((x) => x.name)
    if (n.length === 1) return [{ v: '0', label: `${n[0]} (9 holes)` }]
    return [
      { v: '0,1', label: `${n[0]} then ${n[1]} (18)` },
      { v: '1,0', label: `${n[1]} then ${n[0]} (18)` },
      { v: '0', label: `${n[0]} only (9)` },
      { v: '1', label: `${n[1]} only (9)` },
    ]
  }, [course])

  if (!course) return <div className="page"><p>Add a course first.</p></div>

  const start = () => {
    const nineOrder = order.split(',').map(Number)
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
      <h1>New round</h1>
      <label className="field">
        Course
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
          {data.courses.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Holes
        <select value={order} onChange={(e) => setOrder(e.target.value)}>
          {orders.map((o) => (
            <option key={o.v} value={o.v}>{o.label}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Tees
        <select value={tee} onChange={(e) => setTee(e.target.value)}>
          {course.tees.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <button className="primary big" onClick={start}>Start round</button>
      <p className="hint">
        Holes that are not mapped yet show a button to map them. You can map a hole from the
        couch by tapping the satellite photo, or on the course by standing on the spot.
      </p>
    </div>
  )
}

function HoleView({ round, course }: { round: Round; course: Course }) {
  const { data, update } = useStore()
  const units = data.settings.units
  const holes = roundHoles(round, course)
  const idx = Math.min(round.current, holes.length - 1)
  const hole = holes[idx]
  const nineIdx = round.nineOrder[Math.floor(idx / 9)]
  const nine = course.nines[nineIdx]
  const score = round.scores[idx] ?? {}

  const { fix, error, practice, setPractice } = useLocation(true)
  const [mode, setMode] = useState<TapMode>('target')
  const [editing, setEditing] = useState(false)
  const [target, setTarget] = useState<LngLat | undefined>()

  useEffect(() => setTarget(undefined), [idx])
  useEffect(() => {
    if (!data.settings.keepScreenOn) return
    void screenAwake.enable()
    return () => void screenAwake.disable()
  }, [data.settings.keepScreenOn])

  const player = fix?.position
  const middle = greenMiddle(hole.green)
  const dist = (p?: LngLat) => (player && p ? displayDistance(player, p, units) : undefined)
  const toMiddleYards = player && middle ? yardsBetween(player, middle) : undefined
  // Club for the tapped target if there is one, else for the middle of the green.
  const adviceYards = player && target ? yardsBetween(player, target) : toMiddleYards
  const advice = adviceYards !== undefined ? suggestClub(data.bag, adviceYards) : undefined
  const farAway = toMiddleYards !== undefined && toMiddleYards > 700
  const mapped = Boolean(middle)
  const u = unitShort(units)

  const setHole = (h: Hole) => {
    const nines = course.nines.map((n, i) =>
      i !== nineIdx ? n : { ...n, holes: n.holes.map((x) => (x.number === h.number ? h : x)) },
    )
    update((d) => withCourse(d, { ...course, nines, updatedAt: Date.now() }))
  }
  const setPoint = (kind: EditPoint, p: LngLat | undefined) => {
    if (kind === 'tee') setHole({ ...hole, tee: p })
    else setHole({ ...hole, green: { ...hole.green, [kind]: p } as GreenPoints })
  }
  const setScore = (s: HoleScore) => {
    const scores = round.scores.slice()
    scores[idx] = s
    update((d) => withRound(d, { ...round, scores }))
  }
  const go = (i: number) => update((d) => withRound(d, { ...round, current: i }))

  const onTap = (p: LngLat) => {
    if (mode === 'practice') {
      setPractice(p)
      setMode('target')
    } else if (mode === 'target') {
      setTarget(target ? undefined : p)
    } else {
      setPoint(mode, p)
    }
  }

  const label = (a?: LngLat, b?: LngLat) => (a && b ? `${displayDistance(a, b, units)}` : undefined)
  const from = player ?? hole.tee

  return (
    <div className="hole">
      <div className="map-wrap">
      <MapView
        holeKey={`${course.id}-${nineIdx}-${hole.number}`}
        courseCenter={course.center}
        tee={hole.tee}
        green={hole.green}
        player={player}
        target={target}
        imagery={data.settings.imagery}
        playerToTargetLabel={label(from, target)}
        targetToGreenLabel={label(target, middle)}
        playerToGreenLabel={player ? undefined : label(hole.tee, middle)}
        onTap={onTap}
      />

      <header className="hole-bar">
        <button className="nav" disabled={idx === 0} onClick={() => go(idx - 1)} aria-label="Previous hole">‹</button>
        <div className="hole-title">
          <div className="hole-num">Hole {idx + 1}</div>
          <div className="hole-meta">
            {nine.name} {hole.number} · Par {hole.par}
            {hole.handicap ? ` · Hcp ${hole.handicap}` : ''}
            {hole.yards?.[round.tee] ? ` · ${hole.yards[round.tee]} yd` : ''}
          </div>
        </div>
        <button className="nav" disabled={idx === holes.length - 1} onClick={() => go(idx + 1)} aria-label="Next hole">›</button>
      </header>

      {mapped && !editing && (
        <aside className="yardages" aria-label="Distances to the green">
          <div className="yd small"><span>Back</span><b>{dist(hole.green.back) ?? '–'}</b></div>
          <div className="yd main"><span>Middle</span><b>{dist(middle) ?? '–'}</b></div>
          <div className="yd small"><span>Front</span><b>{dist(hole.green.front) ?? '–'}</b></div>
          <div className="units">{u}</div>
        </aside>
      )}

      <div className="status">
        {practice && (
          <button className="chip warn" onClick={() => setPractice(null)}>Practice spot · tap to use GPS</button>
        )}
        {!practice && error && <span className="chip warn">{error}</span>}
        {!practice && fix && fix.accuracy > 15 && (
          <span className="chip">GPS ±{Math.round(units === 'yards' ? fix.accuracy / 0.9144 : fix.accuracy)} {u}</span>
        )}
        {!practice && !fix && !error && <span className="chip">Finding GPS…</span>}
        {farAway && !editing && <span className="chip">You're away from this hole</span>}
        {mode === 'practice' && <span className="chip accent">Tap the map where you're standing</span>}
        {advice && !farAway && !editing && (
          <span className="chip club">
            {advice.club.name}
            {advice.alternative ? ` or ${advice.alternative.name}` : ''}
          </span>
        )}
      </div>

      <div className="tools">
        <button
          className={mode === 'practice' ? 'tool on' : 'tool'}
          onClick={() => setMode(mode === 'practice' ? 'target' : 'practice')}
          title="Pretend you're standing somewhere"
        >📍</button>
        <button
          className={editing ? 'tool on' : 'tool'}
          onClick={() => {
            setEditing(!editing)
            setMode(editing ? 'target' : mapped ? 'target' : hole.tee ? 'front' : 'tee')
          }}
          title="Map this hole"
        >✎</button>
      </div>
      </div>

      {editing ? (
        <EditPanel
          hole={hole}
          mode={mode}
          setMode={setMode}
          canUseGps={Boolean(fix && !fix.simulated)}
          useGps={(k) => fix && setPoint(k, fix.position)}
          clear={(k) => setPoint(k, undefined)}
          done={() => {
            setEditing(false)
            setMode('target')
          }}
        />
      ) : !mapped ? (
        <div className="panel">
          <p>This hole isn't mapped yet.</p>
          <button className="primary" onClick={() => { setEditing(true); setMode(hole.tee ? 'front' : 'tee') }}>
            Map this hole
          </button>
          <ScoreEntry hole={hole} score={score} onChange={setScore} />
        </div>
      ) : (
        <div className="panel">
          <ScoreEntry hole={hole} score={score} onChange={setScore} />
        </div>
      )}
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
  done: () => void
}) {
  const { hole, mode } = props
  const kinds: EditPoint[] = ['tee', 'front', 'middle', 'back']
  const isSet = (k: EditPoint) => (k === 'tee' ? hole.tee : hole.green[k])
  const editing = kinds.includes(mode as EditPoint) ? (mode as EditPoint) : undefined
  return (
    <div className="panel">
      <p className="hint">
        Pick a spot, then tap it on the map, or stand on it and press Use GPS. Middle is optional:
        without it the app uses halfway between front and back.
      </p>
      <div className="seg">
        {kinds.map((k) => (
          <button key={k} className={mode === k ? 'on' : ''} onClick={() => props.setMode(k)}>
            {isSet(k) ? '✓ ' : ''}{k[0].toUpperCase() + k.slice(1)}
          </button>
        ))}
      </div>
      <div className="row">
        <button disabled={!editing || !props.canUseGps} onClick={() => editing && props.useGps(editing)}>Use GPS</button>
        <button disabled={!editing || !isSet(editing)} onClick={() => editing && props.clear(editing)}>Clear</button>
        <button className="primary" onClick={props.done}>Done</button>
      </div>
    </div>
  )
}

function ScoreEntry({ hole, score, onChange }: { hole: Hole; score: HoleScore; onChange: (s: HoleScore) => void }) {
  const strokes = score.strokes
  const putts = score.putts
  const fw: FairwayResult[] = ['left', 'hit', 'right']
  return (
    <div className="score">
      <Stepper
        label="Score"
        value={strokes}
        placeholder={hole.par}
        min={1}
        onChange={(v) => onChange({ ...score, strokes: v })}
      />
      <Stepper
        label="Putts"
        value={putts}
        placeholder={2}
        min={0}
        onChange={(v) => onChange({ ...score, putts: v })}
      />
      {hole.par > 3 && (
        <div className="fw">
          <span>Fairway</span>
          <div className="seg small">
            {fw.map((f) => (
              <button
                key={f}
                className={score.fairway === f ? 'on' : ''}
                onClick={() => onChange({ ...score, fairway: score.fairway === f ? undefined : f })}
                aria-label={`Fairway ${f}`}
              >
                {f === 'left' ? '←' : f === 'right' ? '→' : '✓'}
              </button>
            ))}
          </div>
        </div>
      )}
      <Stepper
        label="Pen."
        value={score.penalties}
        placeholder={0}
        min={0}
        onChange={(v) => onChange({ ...score, penalties: v || undefined })}
      />
    </div>
  )
}

function Stepper(props: {
  label: string
  value?: number
  placeholder: number
  min: number
  onChange: (v: number | undefined) => void
}) {
  const v = props.value
  return (
    <div className="stepper">
      <span>{props.label}</span>
      <div>
        <button
          aria-label={`Less ${props.label}`}
          onClick={() => props.onChange(v === undefined ? props.placeholder : v <= props.min ? undefined : v - 1)}
        >−</button>
        <b className={v === undefined ? 'empty' : ''} onClick={() => v === undefined && props.onChange(props.placeholder)}>
          {v ?? props.placeholder}
        </b>
        <button
          aria-label={`More ${props.label}`}
          onClick={() => props.onChange(v === undefined ? props.placeholder : v + 1)}
        >+</button>
      </div>
    </div>
  )
}
