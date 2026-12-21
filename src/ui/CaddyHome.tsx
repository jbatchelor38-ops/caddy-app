import { useEffect, useMemo, useRef, useState } from 'react'
import { practicePlan } from '../domain/practice'
import { localBrain, suggestedQuestions } from '../state/ask'
import type { CaddyAnswer } from '../state/ask'
import { caddyContext, practiceInput } from '../state/caddyContext'
import { useStore } from '../state/store'
import { Coach } from './Coach'
import { PracticeGames } from './PracticeGames'
import { SpeakButton } from './Speak'
import { logPatterns, TAG_NAMES } from '../domain/caddyLog'
import { PRE_SHOT_ROUTINE } from '../domain/mental'
import { PlannerCard, TeePlannerScreen } from './TeePlanner'
import { PlanAheadCard, PlanAheadScreen } from './PlanAhead'

type Entry = CaddyAnswer & { id: number }
/** A long answer shows this many lines until you ask for more. */
const LINES_SHOWN = 4
// Kept while the app is open, so a look at the Game tab doesn't lose the answer.
let kept: Entry[] = []
let nextId = 1

/** The Caddy tab when you're not in a round: ask about your game, and what to practice. */
export function CaddyHome() {
  const { data } = useStore()
  const ctx = useMemo(() => caddyContext(data), [data])
  const units = data.settings.units
  const plan = useMemo(
    () => practicePlan(practiceInput(ctx, (y) => (units === 'yards' ? `${Math.round(y)} yd` : `${Math.round(y * 0.9144)} m`))),
    [ctx, units],
  )
  const suggestions = useMemo(() => suggestedQuestions(data), [data])
  const [chat, setChatState] = useState<Entry[]>(kept)
  const setChat = (f: (c: Entry[]) => Entry[]) => setChatState((c) => (kept = f(c)))
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const last = useRef<HTMLDivElement>(null)
  // Earlier answers fold to two lines, and a long list shows its first few, until tapped open.
  const [open, setOpen] = useState<Set<number>>(() => new Set())
  const toggle = (id: number) => setOpen((o) => {
    const n = new Set(o)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })

  const ask = async (q: string) => {
    const question = q.trim()
    if (!question) return
    let a: CaddyAnswer
    try {
      a = await localBrain(question, data, ctx)
    } catch {
      a = { question, text: 'I couldn\u2019t answer that one. Try one of the suggestions.' }
    }
    // Keep the last few: it's a quick look-up, not a saved conversation.
    setChat((c) => [...c, { ...a, id: nextId++ }].slice(-5))
    setText('')
    // Put the keyboard away so the answer isn't hidden behind it.
    input.current?.blur()
    asked.current = true
  }
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) last.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    asked.current = false
  }, [chat])
  const latest = chat[chat.length - 1]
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
          <h1 className="large-title">Caddy</h1>
          <span className="secondary">Plan your round, ask about your game, plan your practice</span>
        </div>
      </header>

      <PlannerCard onOpen={() => setPlanner(true)} />
      <PlanAheadCard onOpen={() => setGamePlan(true)} />

      <h2 className="group-label">Ask your caddy</h2>
      <div className="visually-hidden" role="status">{latest ? [latest.text, ...(latest.lines ?? [])].join(' ') : ''}</div>
      {chat.map((a, i) => {
        const latestOne = i === chat.length - 1
        const shown = open.has(a.id)
        const folded = !latestOne && !shown
        const lines = a.lines ?? []
        const cut = latestOne && !shown && lines.length > LINES_SHOWN + 1 ? lines.slice(0, LINES_SHOWN) : lines
        return (
          <div key={a.id} className={folded ? 'card ask-answer folded' : 'card ask-answer'} ref={latestOne ? last : undefined}>
            <span className="ask-q">{a.question}</span>
            <p className="ask-text">{a.text}</p>
            {!folded && cut.length > 0 && (
              <ul className="ask-lines">
                {cut.map((l) => <li key={l}>{l}</li>)}
              </ul>
            )}
            {(folded || cut.length < lines.length || (shown && !latestOne)) && (
              <button className="text-btn more-btn" aria-expanded={!folded && cut.length === lines.length} onClick={() => toggle(a.id)}>
                {folded ? 'Show more' : cut.length < lines.length ? `Show ${lines.length - cut.length} more` : 'Show less'}
              </button>
            )}
            {latestOne && <SpeakButton text={[a.text, ...lines].join(' ')} label="Read it out" />}
            {latestOne && a.follow && a.follow.length > 0 && (
              <div className="chips">
                {a.follow.map((f) => <button key={f} className="chip" onClick={() => ask(f)}>{f}</button>)}
              </div>
            )}
          </div>
        )
      })}
      <form
        className="ask-box"
        onSubmit={(e) => {
          e.preventDefault()
          ask(text)
        }}
      >
        <label className="ask-field">
        <input
          ref={input}
          aria-label="Ask about your game"
          placeholder="Ask about your game"
          value={text}
          enterKeyHint="send"
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
        />
        </label>
        <button className="btn-small" type="submit" disabled={!text.trim()}>Ask</button>
      </form>
      <div className={chat.length ? 'chips scroller' : 'chips'}>
        {suggestions.map((s) => <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>)}
      </div>
      <p className="footnote">Answers come from your own rounds, shots and bag, worked out on this phone.</p>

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
