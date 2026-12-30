import { useMemo, useState } from 'react'
import { practicePlan } from '../domain/practice'
import { caddyContext, practiceInput } from '../state/caddyContext'
import { useStore } from '../state/store'
import { Coach } from './Coach'
import { PracticeGames } from './PracticeGames'
import { AskPanel } from './AskPanel'
import { logPatterns, TAG_NAMES } from '../domain/caddyLog'
import { PRE_SHOT_ROUTINE } from '../domain/mental'
import { caddyName, yourCaddy } from '../domain/persona'
import { PlannerCard, TeePlannerScreen } from './TeePlanner'
import { PlanAheadCard, PlanAheadScreen } from './PlanAhead'

/** The Caddy tab when you're not in a round: ask about your game, and what to practice. */
export function CaddyHome() {
  const { data } = useStore()
  const ctx = useMemo(() => caddyContext(data), [data])
  const units = data.settings.units
  const plan = useMemo(
    () => practicePlan(practiceInput(ctx, (y) => (units === 'yards' ? `${Math.round(y)} yd` : `${Math.round(y * 0.9144)} m`))),
    [ctx, units],
  )
  const log = useMemo(() => logPatterns(data.log), [data.log])
  const [coach, setCoach] = useState(false)
  const focusAreas = useMemo(() => plan.focus.map((f) => f.area), [plan])
  const [planner, setPlanner] = useState(false)
  const [gamePlan, setGamePlan] = useState(false)
  if (planner) return <TeePlannerScreen onBack={() => setPlanner(false)} />
  if (gamePlan) return <PlanAheadScreen onBack={() => setGamePlan(false)} />

  return (
    <div className="page">
      <header className="page-head">
        <div className="stack">
          <h1 className="large-title">{caddyName(data.settings)}</h1>
          <span className="secondary">Plan your round, ask about your game, plan your practice</span>
        </div>
      </header>

      <PlannerCard onOpen={() => setPlanner(true)} />
      <PlanAheadCard onOpen={() => setGamePlan(true)} />

      <h2 className="group-label">Ask {yourCaddy(data.settings)}</h2>
      <AskPanel id="home" ctx={ctx} />
      <p className="footnote">Answers come from your own rounds, shots and bag, worked out on this phone. Once you set up Voice, talking works on this phone too, without signal.</p>

      {log.notes > 0 && (
        <>
          <h2 className="group-label">Caddy Log</h2>
          <section className="card log-card">
            <p className="body">
              {log.notes} note{log.notes === 1 ? '' : 's'} from {log.rounds} round{log.rounds === 1 ? '' : 's'}
              {log.top.length ? `. Most often: ${log.top.slice(0, 3).map((t) => `${TAG_NAMES[t.tag].toLowerCase()} (${t.count})`).join(', ')}.` : '.'}
            </p>
            {log.tips.length > 0 ? (
              <ul className="ask-lines">{log.tips.slice(0, 3).map((t) => <li key={t}>{t}</li>)}</ul>
            ) : (
              <p className="footnote flush">A few more notes with the same club and I&rsquo;ll start spotting habits.</p>
            )}
          </section>
        </>
      )}
      <h2 className="group-label">Mental game</h2>
      <section className="card routine-card">
        <div className="card-head">
          <h3 className="card-title">Pre-shot routine</h3>
          <span className="practice-min">20 sec</span>
        </div>
        <ol className="routine-mini">
          {PRE_SHOT_ROUTINE.map((s) => <li key={s.cue}>{s.cue}</li>)}
        </ol>
        <p className="practice-why">
          Three slow breaths, then the same five steps before every full shot. The coach paces you through it, so it becomes habit. After a bad hole, the Play tab gives you a reset for the next one.
        </p>
        <button className="btn-filled" onClick={() => setCoach(true)}>Start the Coach</button>
      </section>
      {coach && <Coach mode="routine" onClose={() => setCoach(false)} />}

      <h2 className="group-label">Practice plan</h2>
      {plan.focus.length === 0 ? (
        <p className="footnote">{plan.basis}</p>
      ) : (
        <>
          {plan.focus.map((f, i) => (
            <section key={f.area} className="card practice-card">
              <div className="card-head">
                <h3 className="card-title">{i + 1}. {f.title}</h3>
                <span className="practice-min">{f.minutes} min</span>
              </div>
              <p className="practice-why">{f.why}</p>
              <ul className="drills">
                {f.drills.map((dr) => (
                  <li key={dr.name}><b>{dr.name}.</b> {dr.how}</li>
                ))}
              </ul>
            </section>
          ))}
          <p className="footnote">
            An hour split by where you lose the most. {plan.basis}
          </p>
        </>
      )}

      <PracticeGames focus={focusAreas} level={plan.level} />
    </div>
  )
}
