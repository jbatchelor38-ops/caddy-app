import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { inStyle, manner } from '../domain/persona'
import { MAX_NOTE } from '../domain/caddyLog'
import { shotStory } from '../domain/shotStory'
import { isAsking, readTold } from '../domain/spoken'
import { tap } from '../platform/haptics'
import { listen, listeningRests, micFree } from '../platform/listen'
import type { Listening, ListenTrouble } from '../platform/listen'
import { readVoicePrefs, speak, stopSpeaking } from '../platform/speech'
import { usePack } from '../platform/voice/pack'
import { micFree as voiceDone, startVoice, warmVoice } from '../platform/voice/voice'
import type { VoiceStage } from '../platform/voice/voice'
import { recognizerClass } from '../platform/voiceNotes'
import { localBrain, suggestedQuestions } from '../state/ask'
import type { CaddyAnswer } from '../state/ask'
import type { LiveHole } from '../state/askLive'
import type { CaddyContext } from '../state/caddyContext'
import { useStore } from '../state/store'
import { CloseIcon, MicIcon } from './icons'
import { SpeakButton } from './Speak'
import { VoiceMeter } from './VoiceMeter'
import { VoiceSetup } from './VoiceSetup'
import { phrasesFor, VOICE_TROUBLE } from './voiceWords'

type Entry = CaddyAnswer & { id: number; /** Your own words, not a suggestion you tapped. */ own?: boolean }
/** A long answer shows this many lines until you ask for more. */
const LINES_SHOWN = 4
// Kept while the app is open, so a look at another tab doesn't lose the answer.
// Only for the hole it was asked on: yardages from another one would mislead.
let kept: { id: string; chat: Entry[] } = { id: '', chat: [] }
let nextId = 1

const KEYBOARD = 'Tap the box and use the microphone key on your keyboard, or type it.'
const KEYBOARD_NOW = 'Use the microphone key on your keyboard, then tap Send. To talk as often as you like, set up Voice.'
const TROUBLE: Record<ListenTrouble, string> = {
  denied: `The microphone is off for this app. ${KEYBOARD}`,
  unavailable: `Your iPhone isn\u2019t letting this app listen. ${KEYBOARD}`,
  deaf: `I couldn\u2019t hear anything. Tap the microphone button again to open your keyboard, and use the microphone key there.`,
  silent: `I didn\u2019t hear anything. Try again, or tap the box and use the microphone key on your keyboard.`,
  network: `Listening needs a signal right now. You can type it instead.`,
}

/**
 * Ask by typing, by voice or by tapping a suggestion. `onTell` gets first
 * look at what you said, for scores, clubs, lies and notes, and says so when
 * it took it; `children` is where its card goes, under the answers.
 */
export function AskPanel({ id, ctx, live, onTell, onNote, talker, asker, listenNow, children }: {
  /** What the answers belong to: "home", or a hole of a round. */
  id: string
  ctx: CaddyContext
  live?: LiveHole
  /** Returns what to say back when it wasn't a question. */
  onTell?: (text: string) => string | undefined
  /** Keeps what you said as a note, when an answer wasn't what you wanted. */
  onNote?: (text: string) => void
  /** Set to what answers a question, for words first taken as a note. */
  asker?: RefObject<((text: string) => void) | null>
  /** Set to what the microphone button does, for a card with one of its own. */
  talker?: RefObject<(() => void) | null>
  /** Opened by a microphone button, so it's listening as soon as it's open. */
  listenNow?: boolean
  children?: ReactNode
}) {
  const { data } = useStore()
  const { persona, brief } = data.settings
  const suggestions = useMemo(() => suggestedQuestions(data, live), [data, live])
  const [chat, setChatState] = useState<Entry[]>(kept.id === id ? kept.chat : [])
  const setChat = (f: (c: Entry[]) => Entry[]) => setChatState((c) => {
    const next = f(c)
    kept = { id, chat: next }
    return next
  })
  const input = useRef<HTMLInputElement>(null)
  const last = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const [heard, setHeard] = useState<string>()
  const [stage, setStage] = useState<VoiceStage>('opening')
  const [speaking, setSpeaking] = useState(false)
  const pack = usePack()
  /** Set Up Voice is showing, or was put off for now. */
  const [offer, setOffer] = useState<'yes' | 'later'>()
  const meter = useRef<((level: number) => void) | null>(null)
  const [trouble, setTrouble] = useState<string>()
  const ear = useRef<Listening | undefined>(undefined)
  useEffect(() => () => {
    ear.current?.cancel()
    ear.current = undefined
  }, [])
  // Ready by the time you reach for the button.
  useEffect(() => {
    if (pack.state === 'ready') warmVoice()
  }, [pack.state])
  // Earlier answers fold to two lines, and a long list shows its first few, until tapped open.
  const [open, setOpen] = useState<Set<number>>(() => new Set())
  const toggle = (n: number) => setOpen((o) => {
    const next = new Set(o)
    if (next.has(n)) next.delete(n)
    else next.add(n)
    return next
  })
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) last.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    asked.current = false
  }, [chat])

  const send = async (words: string, { spoken = false, own = true, ask = false } = {}) => {
    const question = words.trim()
    if (!question) return
    setText('')
    setTrouble(undefined)
    const aloud = (t: string) => {
      if (!spoken || !readVoicePrefs().answers) return
      void Promise.all([micFree(), voiceDone()]).then(() => {
        // You're already talking again.
        if (!ear.current) setSpeaking(speak(t, { onEnd: () => setSpeaking(false) }))
      })
    }
    // Put the keyboard away so the answer isn't hidden behind it.
    input.current?.blur()
    const told = ask ? undefined : onTell?.(question)
    if (told !== undefined) {
      aloud(told)
      return
    }
    let a: CaddyAnswer
    try {
      a = !onTell && readTold(question, { bag: data.bag })?.kind === 'score'
        ? { question, text: 'There\u2019s no round going, so there\u2019s no card to put that on. Start one on the Play tab and tell me again.' }
        : await localBrain(question, data, ctx, live)
    } catch {
      a = { question, text: 'I couldn\u2019t answer that one. Try one of the suggestions.' }
    }
    asked.current = true
    // Keep the last few: it's a quick look-up, not a saved conversation.
    setChat((c) => [...c, { ...a, own, id: nextId++ }].slice(-5))
    aloud(out(a))
  }
  // "Just the Club" keeps the reasons on the screen, a tap away.
  const out = (a: CaddyAnswer) => inStyle(persona, a.unsure ? 'unsure' : 'answer', [a.text, ...(brief && !a.unsure ? [] : a.lines ?? [])].join(' '), a.question)

  const quiet = () => {
    stopSpeaking()
    setSpeaking(false)
  }
  const cancel = () => {
    ear.current?.cancel()
    ear.current = undefined
    setHeard(undefined)
  }
  const talk = () => {
    if (ear.current) return ear.current.stop()
    setTrouble(undefined)
    if (pack.state === 'downloading' || ((pack.state === 'none' || pack.state === 'failed') && offer !== 'later')) {
      setOffer('yes')
      return
    }
    if (pack.state !== 'ready' && listeningRests()) {
      // Inside the tap, so the keyboard comes up.
      input.current?.focus()
      setTrouble(KEYBOARD_NOW)
      return
    }
    // Listening while the phone is talking hears the phone, or nothing at all.
    quiet()
    setHeard('')
    setStage('opening')
    setOffer((o) => (o === 'yes' ? undefined : o))
    const over = () => {
      ear.current = undefined
      setHeard(undefined)
    }
    const done = (t: string) => {
      over()
      tap()
      void send(t, { spoken: true })
    }
    if (pack.state === 'ready') {
      ear.current = startVoice({
        feature: 'ask',
        phrases: phrasesFor(data),
        handsFree: true,
        // About a named shot, there may be another one coming.
        mostMs: 45_000,
        moreMs: (w) => (onTell && !isAsking(w) && shotStory(w).some((p) => p.named && p.kind !== 'putt') ? 1400 : 0),
        on: {
          stage: (s) => {
            if (s === 'listening') tap(12)
            setStage(s)
          },
          level: (l) => meter.current?.(l),
          words: setHeard,
          done: (r) => done(r.text),
          trouble: (why) => {
            over()
            if (why !== 'replaced') setTrouble(VOICE_TROUBLE[why])
          },
        },
      })
      return
    }
    ear.current = listen({
      ready: () => {
        tap(12)
        setStage('listening')
      },
      words: setHeard,
      done,
      trouble: (why) => {
        over()
        setTrouble(TROUBLE[why])
      },
    })
  }
  useEffect(() => {
    if (talker) talker.current = talk
    if (asker) asker.current = (t) => void send(t, { ask: true })
  })
  // Only once voice is on the phone: nobody asked for a download or the keyboard yet.
  const opened = useRef(false)
  useEffect(() => {
    if (!listenNow || opened.current || pack.state === 'checking') return
    opened.current = true
    if (pack.state === 'ready') talk()
    // Once, when it's known whether voice is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pack.state])
  useEffect(() => () => {
    opened.current = false
  }, [])
  const canTalk = pack.state === 'ready' || pack.state === 'none' || pack.state === 'downloading' || pack.state === 'failed' || Boolean(recognizerClass())

  // The box stays put while the rest scrolls, so bring the reason out from behind it.
  const why = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (trouble) why.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [trouble])

  const latest = chat[chat.length - 1]
  const listening = heard !== undefined
  return (
    <>
      <div className="visually-hidden" role="status">{latest ? out(latest) : ''}</div>
      {chat.map((a, i) => {
        const latestOne = i === chat.length - 1
        const shown = open.has(a.id)
        const folded = !latestOne && !shown
        const lines = a.lines ?? []
        const cut = latestOne && !shown && brief && !a.unsure ? [] : latestOne && !shown && lines.length > LINES_SHOWN + 1 ? lines.slice(0, LINES_SHOWN) : lines
        const says = manner(persona, a.unsure ? 'unsure' : 'answer', a.question).before
        return (
          <div key={a.id} className={folded ? 'card ask-answer folded' : 'card ask-answer'} ref={latestOne ? last : undefined}>
            <span className="ask-q">{a.question}</span>
            {latestOne && says && <p className="caddy-says">{says}</p>}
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
            {latestOne && !a.unsure && <SpeakButton text={out(a)} label="Read it out" />}
            {latestOne && onNote && a.own && (a.unsure || !isAsking(a.question)) && (
              <button
                className="btn-tinted"
                onClick={() => {
                  setChat((c) => c.filter((x) => x.id !== a.id))
                  onNote(a.question)
                }}
              >
                Save as a Note
              </button>
            )}
            {latestOne && a.follow && a.follow.length > 0 && (
              <div className="chips">
                {a.follow.map((f) => <button key={f} className="chip" onClick={() => void send(f, { own: false })}>{f}</button>)}
              </div>
            )}
          </div>
        )
      })}
      {children}
      {trouble && <p ref={why} className="ask-trouble" role="alert">{trouble}</p>}
      {offer === 'yes' && (
        <VoiceSetup
          onLater={() => setOffer('later')}
          onKeyboard={() => {
            setOffer('later')
            input.current?.focus()
          }}
        />
      )}
      {speaking && (
        <div className="group undo-row" role="status">
          <span>Speaking</span>
          <button type="button" className="btn-small" onClick={quiet}>Stop</button>
        </div>
      )}
      <form
        className={listening && stage === 'listening' ? 'ask-box listening' : 'ask-box'}
        onSubmit={(e) => {
          e.preventDefault()
          void send(text)
        }}
      >
        {listening ? (
          <>
            <button type="button" className="ask-mic cancel" aria-label="Cancel listening" onClick={cancel}><CloseIcon size={16} /></button>
            <span className="ask-heard">
              <span className="ask-stage" role="status">
                {stage === 'listening' && pack.state === 'ready' && <VoiceMeter feed={meter} />}
                {stage === 'opening' ? 'Opening the microphone\u2026' : stage === 'listening' ? 'Listening' : 'Working it out\u2026'}
              </span>
              {heard && <span className="ask-words">{heard}</span>}
            </span>
            <button type="button" className="btn-small" disabled={stage !== 'listening'} onClick={talk}>Done</button>
          </>
        ) : (
          <>
            <label className="ask-field">
              <input
                ref={input}
                aria-label={live ? 'Ask a question, or tell the caddy a score, club, lie or note' : 'Ask about your game'}
                placeholder={live ? 'Ask, or tell me' : 'Ask about your game'}
                value={text}
                enterKeyHint="send"
                maxLength={MAX_NOTE}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            {canTalk && <button type="button" className="ask-mic" aria-label="Talk to your caddy" onClick={talk}><MicIcon size={20} /></button>}
            <button className="btn-small" type="submit" disabled={!text.trim()}>{live ? 'Send' : 'Ask'}</button>
          </>
        )}
      </form>
      <div className={chat.length ? 'chips scroller' : 'chips'}>
        {suggestions.map((s) => <button key={s} className="chip" onClick={() => void send(s, { own: false })}>{s}</button>)}
      </div>
    </>
  )
}
