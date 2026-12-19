import { Component, useEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { knownHandicap, planRound } from '../domain/gameplan'
import type { HoleMode } from '../domain/gameplan'
import { courseHandicap, roundRating } from '../domain/handicap'
import { clubStats, fairwayCounts, missSide, realLateral, statsForClub } from '../domain/learning'
import { roundHoles } from '../domain/scoring'
import type { Club, Course } from '../domain/types'
import { useStore } from '../state/store'
import { tracking } from '../state/tracking'
import { unitShort } from './format'
import { ChevronLeft } from './icons'

const MODE_LABEL: Record<HoleMode, string> = { attack: 'Attack', steady: 'Steady', safe: 'Play safe' }

/** A hole-by-hole plan for a round, before you tee off or during it. */
export function GamePlan({ course, nineOrder, tee, current, onBack, backLabel }: {
  course: Course
  nineOrder: number[]
  tee: string
  /** During a round: the hole you're on, 0-based. */
  current?: number
  onBack: () => void
  backLabel: string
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

  // Your index as the app works it out, else the newest one from 18Birdies.
  const index = useMemo(
    () => tracking(data).handicap.index ?? knownHandicap(data.history),
    // Only what the handicap is worked out from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.rounds, data.courses, data.history],
  )
  // Your misses, as the Caddy tab uses them.
  const misses = useMemo(() => {
    const stats = clubStats(data.shots, data.bag)
    return {
      teeMiss: missSide(fairwayCounts(data.rounds.map((r) => r.scores), data.history)),
      clubMiss: (c: Club) => realLateral(statsForClub(stats, c)),
    }
  }, [data.shots, data.bag, data.rounds, data.history])

  const orderKey = nineOrder.join(',')
  const plan = useMemo(() => {
    const order = orderKey.split(',').map(Number)
    const holes = order.flatMap((n) => (course.nines[n]?.holes ?? []).map((hole) => ({ hole, nineName: course.nines[n].name, nineIdx: n })))
    // Your scores on each hole in finished rounds here.
    const past = new Map<string, number[]>()
    for (const r of data.rounds) {
      if (!r.finishedAt || r.courseId !== course.id) continue
      const played = r.nineOrder.flatMap((n) => (course.nines[n]?.holes ?? []).map((h) => `${n}-${h.number}`))
      roundHoles(r, course).forEach((_, i) => {
        const st = r.scores[i]?.strokes
        if (!st || !played[i]) return
        past.set(played[i], [...(past.get(played[i]) ?? []), st])
      })
    }
    const rating = roundRating(course, { nineOrder: order, tee })
    return planRound({
      holes,
      tee,
      bag: data.bag,
      handicap: index,
      courseStrokes: rating && index !== undefined ? courseHandicap(index, rating, order.length === 1 ? 9 : 18) : undefined,
      history: holes.map((x) => past.get(`${x.nineIdx}-${x.hole.number}`) ?? []),
      teeMiss: misses.teeMiss,
      clubMiss: misses.clubMiss,
      fmt: (y) => `${inUnits(y)} ${u}`,
    })
    // inUnits and u follow units.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course, orderKey, tee, data.bag, data.rounds, index, misses, units])

  const counts = { attack: 0, steady: 0, safe: 0 }
  for (const h of plan.holes) if (h.mapped) counts[h.mode]++
  const unmapped = plan.holes.filter((h) => !h.mapped).length

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> {backLabel}</button></div>
        <h1 className="large-title">Game Plan</h1>
      </header>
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
