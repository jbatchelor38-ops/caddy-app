import { useEffect, useMemo, useRef, useState } from 'react'
import { practicePlan } from '../domain/practice'
import { localBrain, suggestedQuestions } from '../state/ask'
import type { CaddyAnswer } from '../state/ask'
import { caddyContext, practiceInput } from '../state/caddyContext'
import { useStore } from '../state/store'
import { SpeakButton } from './Speak'

/** The Caddy tab when you're not in a round: ask about your game, and what to practice. */
export function CaddyHome() {
  const { data } = useStore()
  const ctx = useMemo(() => caddyContext(data), [data])
  const plan = useMemo(() => practicePlan(practiceInput(ctx)), [ctx])
  const suggestions = useMemo(() => suggestedQuestions(data), [data])
  const [chat, setChat] = useState<CaddyAnswer[]>([])
  const [text, setText] = useState('')
  const last = useRef<HTMLDivElement>(null)

  const ask = async (q: string) => {
    const question = q.trim()
    if (!question) return
    let a: CaddyAnswer
    try {
      a = await localBrain(question, data)
    } catch {
      a = { question, text: 'I couldn\u2019t answer that one. Try one of the suggestions.' }
    }
    // Keep the last few: it's a quick look-up, not a saved conversation.
    setChat((c) => [...c, a].slice(-5))
    setText('')
  }
  useEffect(() => {
    last.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [chat])

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="large-title">Caddy</h1>
        <p className="secondary">
          Ask about your game or plan your practice. Start a round on the Play tab and I&rsquo;ll pick a club for every shot.
        </p>
      </header>

      <span className="group-label">Ask your caddy</span>
      {chat.map((a, i) => (
        <div key={i} className="card ask-answer" ref={i === chat.length - 1 ? last : undefined} aria-live={i === chat.length - 1 ? 'polite' : undefined}>
          <span className="ask-q">{a.question}</span>
          <p className="ask-text">{a.text}</p>
          {a.lines && a.lines.length > 0 && (
            <ul className="ask-lines">
              {a.lines.map((l) => <li key={l}>{l}</li>)}
            </ul>
          )}
          {i === chat.length - 1 && <SpeakButton text={[a.text, ...(a.lines ?? [])].join(' ')} label="Read it out" />}
          {i === chat.length - 1 && a.follow && a.follow.length > 0 && (
            <div className="chips">
              {a.follow.map((f) => <button key={f} className="chip" onClick={() => ask(f)}>{f}</button>)}
            </div>
          )}
        </div>
      ))}
      <form
        className="ask-box"
        onSubmit={(e) => {
          e.preventDefault()
          ask(text)
        }}
      >
        <input
          aria-label="Ask about your game"
          placeholder="Ask about your game"
          value={text}
          enterKeyHint="send"
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn-small" type="submit" disabled={!text.trim()}>Ask</button>
      </form>
      {chat.length === 0 && (
        <div className="chips">
          {suggestions.map((s) => <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>)}
        </div>
      )}
      <p className="footnote">Answers come from your own rounds, shots and bag, worked out on this phone.</p>

      <span className="group-label">Practice plan</span>
      {plan.focus.length === 0 ? (
        <p className="footnote">{plan.basis}</p>
      ) : (
        <>
          {plan.focus.map((f, i) => (
            <section key={f.area} className="card practice-card">
              <div className="card-head">
                <h2 className="card-title">{i + 1}. {f.title}</h2>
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
    </div>
  )
}
