import { useEffect, useMemo } from 'react'
import { knownHandicap, planRound } from '../domain/gameplan'
import { courseHandicap, roundRating } from '../domain/handicap'
import { tracking } from '../state/tracking'
import type { HoleMode } from '../domain/gameplan'
import type { Course } from '../domain/types'
import { useStore } from '../state/store'
import { unitShort } from './format'
import { ChevronLeft } from './icons'

const MODE_LABEL: Record<HoleMode, string> = { attack: 'Attack', steady: 'Steady', safe: 'Play safe' }

/** A hole-by-hole plan for a round, before you tee off. */
export function GamePlan({ course, nineOrder, tee, onBack, backLabel }: {
  course: Course
  nineOrder: number[]
  tee: string
  onBack: () => void
  backLabel: string
}) {
  const { data } = useStore()
  const units = data.settings.units
  const u = unitShort(units)
  const inUnits = (y: number) => (units === 'yards' ? Math.round(y) : Math.round(y * 0.9144))

  // Open at the top, not where the Caddy page was scrolled to.
  useEffect(() => {
    document.querySelector('.app main')?.scrollTo(0, 0)
  }, [])

  const plan = useMemo(() => {
    const holes = nineOrder.flatMap((n) => (course.nines[n]?.holes ?? []).map((hole) => ({ hole, nineName: course.nines[n].name, nineIdx: n })))
    // Your scores on each hole in finished rounds here.
    const past = new Map<string, number[]>()
    for (const r of data.rounds) {
      if (!r.finishedAt || r.courseId !== course.id) continue
      r.nineOrder.forEach((n, k) =>
        (course.nines[n]?.holes ?? []).forEach((h, i) => {
          const st = r.scores[k * 9 + i]?.strokes
          if (!st) return
          const key = `${n}-${h.number}`
          past.set(key, [...(past.get(key) ?? []), st])
        }),
      )
    }
    // Your index as the app works it out, else the newest one from 18Birdies; then strokes on these tees.
    const index = tracking(data).handicap.index ?? knownHandicap(data.history)
    const rating = roundRating(course, { nineOrder, tee })
    return planRound({
      holes,
      tee,
      bag: data.bag,
      handicap: index,
      courseStrokes: rating && index !== undefined ? courseHandicap(index, rating, holes.length === 9 ? 9 : 18) : undefined,
      history: holes.map((x) => past.get(`${x.nineIdx}-${x.hole.number}`) ?? []),
      fmt: (y) => `${inUnits(y)} ${u}`,
    })
    // inUnits and u follow units.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course, nineOrder, tee, data, units])

  const counts = { attack: 0, steady: 0, safe: 0 }
  for (const h of plan.holes) counts[h.mode]++

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> {backLabel}</button></div>
        <h1 className="large-title">Game Plan</h1>
      </header>
      <div className="tiles">
        <div className="tile"><span>Par</span><b>{plan.par}</b></div>
        <div className="tile"><span>Your target</span><b>{plan.target}</b></div>
        <div className="tile"><span>Attack</span><b className="mode-attack">{counts.attack}</b></div>
        <div className="tile"><span>Play safe</span><b className="mode-safe">{counts.safe}</b></div>
      </div>
      <p className="footnote">
        {plan.handicap !== undefined
          ? `Your target is par plus the ${plan.target - plan.par} strokes a ${plan.handicap} index gets here, hardest holes first. `
          : 'Import your 18Birdies rounds to set a target from your handicap. '}
        Plans use your mapped tees, greens and hazards and your bag's carries, with no wind. On the
        course, the Caddy tab adds the wind and where you really are.
      </p>
      {plan.holes.map((h) => (
        <div key={h.index} className="group plan-hole">
          <div className="plan-head">
            <span className="plan-num">{h.index + 1}</span>
            <span className="stack">
              <b>Par {h.hole.par}{h.yards ? ` · ${inUnits(h.yards)} ${u}` : ''}</b>
              <span className="secondary small">
                {h.nineName} {h.hole.number}{h.hole.handicap ? ` · Hcp ${h.hole.handicap}` : ''}
                {h.strokes ? ` · your par ${h.yourPar}` : ''}
              </span>
            </span>
            <span className={`mode-chip mode-${h.mode}`}>{MODE_LABEL[h.mode]}</span>
          </div>
          {h.club && <p className="plan-club">{h.hole.par === 3 ? 'Club' : 'Off the tee'}: <b>{h.club.name}</b></p>}
          {h.notes.map((n) => <p key={n} className="plan-note">{n}</p>)}
        </div>
      ))}
    </div>
  )
}
