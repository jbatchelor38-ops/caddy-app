import { useEffect, useMemo, useRef, useState } from 'react'
import { practicePlan } from '../domain/practice'
import { localBrain, suggestedQuestions } from '../state/ask'
import type { CaddyAnswer } from '../state/ask'
import { caddyContext, practiceInput } from '../state/caddyContext'
import { useStore } from '../state/store'
import { SpeakButton } from './Speak'

type Entry = CaddyAnswer & { id: number }
// Kept while the app is open, so a look at the Bag tab doesn't lose the answer.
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

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="large-title">Caddy</h1>
        <p className="secondary">
          Ask about your game or plan your practice. Start a round on the Play tab and I&rsquo;ll pick a club for every shot.
        </p>
      </header>

      <h2 className="group-label">Ask your caddy</h2>
      <div className="visually-hidden" role="status">{latest ? [latest.text, ...(latest.lines ?? [])].join(' ') : ''}</div>
      {chat.map((a, i) => (
        <div key={a.id} className="card ask-answer" ref={i === chat.length - 1 ? last : undefined}>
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
    </div>
  )
}
