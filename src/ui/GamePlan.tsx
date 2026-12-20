import { Component, useEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import type { HoleMode } from '../domain/gameplan'
import type { Course } from '../domain/types'
import { planForCourse, planIndex, planMisses } from '../state/plan'
import { useStore } from '../state/store'
import { unitShort } from './format'
import { ChevronLeft } from './icons'
import { lastTimeHere, lastTimeLine } from '../domain/caddyLog'

const MODE_LABEL: Record<HoleMode, string> = { attack: 'Attack', steady: 'Steady', safe: 'Play safe' }

/** A hole-by-hole plan for a round, before you tee off or during it. */
export function GamePlan({ course, nineOrder, tee, current, onBack, backLabel, controls }: {
  course: Course
  nineOrder: number[]
  tee: string
  /** During a round: the hole you're on, 0-based. */
  current?: number
  onBack: () => void
  backLabel: string
  /** Choices shown above the plan, such as which course and nines. */
  controls?: ReactNode
}) {
  const { data } = useStore()
  const units = data.settings.units
  const u = unitShort(units)
  const inUnits = (y: number) => (units === 'yards' ? Math.round(y) : Math.round(y * 0.9144))
  const here = useRef<HTMLElement>(null)

  // Open at the hole you're on during a round, otherwise at the top.
  useEffect(() => {
    if (here.current) here.current.scrollIntoView({ block: 'center' })
    else document.querySelector('.app main')?.scrollTo(0, 0)
  }, [])

  // Only what the handicap is worked out from.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const index = useMemo(() => planIndex(data), [data.rounds, data.courses, data.history])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const misses = useMemo(() => planMisses(data), [data.shots, data.bag, data.rounds, data.history])

  const orderKey = nineOrder.join(',')
  const plan = useMemo(
    () => planForCourse(data, course, orderKey.split(',').map(Number), tee, (y) => `${inUnits(y)} ${u}`, index, misses),
    // inUnits and u follow units; the plan reads only these parts of data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [course, orderKey, tee, data.bag, data.rounds, index, misses, units],
  )

  // What you wrote in the Caddy Log the last time you played each hole.
  const lastTimes = useMemo(
    () =>
      plan.holes.map((h) => {
        const nine = orderKey.split(',').map(Number)[Math.floor(h.index / 9)]
        const fmt = (y: number) => `${inUnits(y)} ${u}`
        return nine === undefined ? undefined : lastTimeLine(lastTimeHere(data.log, { courseId: course.id, nine, holeNumber: h.hole.number }, data.activeRoundId), fmt)
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, data.log, course.id, orderKey, data.activeRoundId, units],
  )

  const counts = { attack: 0, steady: 0, safe: 0 }
  for (const h of plan.holes) if (h.mapped) counts[h.mode]++
  const unmapped = plan.holes.filter((h) => !h.mapped).length

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> {backLabel}</button></div>
        <h1 className="large-title">Game Plan</h1>
      </header>
      {controls}
      <div className="tiles">
        <div className="tile"><span>Par</span><b>{plan.par}</b></div>
        <div className="tile"><span>Good day</span><b>{plan.handicap !== undefined ? plan.target : '–'}</b></div>
        <div className="tile"><span>Attack</span><b className="mode-attack">{counts.attack}</b></div>
        <div className="tile"><span>Play safe</span><b className="mode-safe">{counts.safe}</b></div>
      </div>
      <p className="footnote">
        {plan.handicap !== undefined
          ? `A good day is par plus the ${plan.target - plan.par} strokes a ${plan.handicap} index gets here, on the hardest holes: your par on each hole. Most rounds land a few over it. `
          : 'Finish a few rounds here, or import your 18Birdies rounds, to set a target from your handicap. '}
        {unmapped ? `${unmapped} ${unmapped === 1 ? 'hole isn\u2019t' : 'holes aren\u2019t'} mapped yet: map the tee and green on the Hole tab to get a plan there. ` : ''}
        Plans use your mapped tees, greens and hazards, your bag and your usual misses, with no wind. On
        the course, the Caddy tab adds the wind and where you really are. Averages come from rounds
        finished in this app.
      </p>
      {plan.holes.map((h) => (
        <section
          key={h.index}
          ref={h.index === current ? here : undefined}
          className={h.index === current ? 'group plan-hole now' : 'group plan-hole'}
          aria-current={h.index === current ? 'step' : undefined}
        >
          <div className="plan-head">
            <span className="plan-num" aria-hidden="true">{h.index + 1}</span>
            <span className="stack">
              <h2 className="plan-title">
                <span className="visually-hidden">Hole {h.index + 1}: </span>
                Par {h.hole.par}{h.yards ? ` · ${inUnits(h.yards)} ${u}` : ''}
              </h2>
              <span className="secondary small">
                {h.nineName} {h.hole.number}{h.hole.handicap ? ` · Hcp ${h.hole.handicap}` : ''}
                {h.strokes ? ` · your par ${h.yourPar}` : ''}
                {h.index === current ? ' · you\u2019re here' : ''}
              </span>
            </span>
            {h.mapped ? (
              <span className={`mode-chip mode-${h.mode}`}><span className="visually-hidden">Plan: </span>{MODE_LABEL[h.mode]}</span>
            ) : (
              <span className="mode-chip mode-none">Not mapped</span>
            )}
          </div>
          {h.club && (
            <p className="plan-club">
              {h.hole.par === 3 ? 'Club' : 'Off the tee'}: <b>{h.club.name}</b>{h.clubOr ? <> or <b>{h.clubOr.name}</b></> : null}
            </p>
          )}
          {h.mapped && h.notes.map((n, i) => <p key={n} className={i === 0 ? 'plan-note first' : 'plan-note'}>{n}</p>)}
          {lastTimes[h.index] && <p className="plan-note log-note">{lastTimes[h.index]}</p>}
        </section>
      ))}
    </div>
  )
}

/** If the plan ever trips over damaged data, say so and offer a way back instead of a blank screen. */
export class PlanBoundary extends Component<{ onBack: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="page">
        <header className="page-head">
          <div className="nav-row"><button className="text-btn" onClick={this.props.onBack}><ChevronLeft size={22} /> Back</button></div>
          <h1 className="large-title">Game Plan</h1>
        </header>
        <p className="secondary">The game plan couldn't be made from this course's saved data. Your round and scores are fine.</p>
      </div>
    )
  }
}
