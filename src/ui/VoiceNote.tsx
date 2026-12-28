import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { guessKind, KIND_NAMES, MAX_NOTE, readSpoken, TAG_NAMES } from '../domain/caddyLog'
import type { LogEntry, LogKind } from '../domain/caddyLog'
import type { Course, Round, Shot } from '../domain/types'
import { tap } from '../platform/haptics'
import { MAX_SECONDS, saveRecording, startRecording } from '../platform/voiceNotes'
import { packState, usePack } from '../platform/voice/pack'
import { startVoice } from '../platform/voice/voice'
import type { VoiceSession } from '../platform/voice/voice'
import { newId } from '../state/helpers'
import { addLogEntry, holeLog, whereInRound } from '../state/log'
import { useStore } from '../state/store'
import { CloseIcon, MicIcon } from './icons'
import { VoiceMeter } from './VoiceMeter'
import { phrasesFor, VOICE_TROUBLE } from './voiceWords'

type Stage = 'starting' | 'listening' | 'saving' | 'saved' | 'failed'

/**
 * The Caddy Log as a voice note: it starts listening as soon as it opens,
 * you say what happened, and tap Done. The hole, the shot and the club fill
 * themselves in; words like "pulled it left" or "chunked" become the tags
 * the caddy learns from.
 */
export function VoiceNoteSheet({ round, course, hole, par, onTee, shot, club, onType, onClose }: {
  round: Round
  course: Course | undefined
  /** Hole in the round, from 1. */
  hole: number
  par: number
  onTee: boolean
  /** The GPS shot the note is about, when there is one. */
  shot?: Shot
  /** The club in hand when there's no GPS shot. */
  club?: string
  /** Switch to the typed Caddy Log. */
  onType: () => void
  onClose: () => void
}) {
  const { data, update } = useStore()
  const [stage, setStage] = useState<Stage>('starting')
  const [words, setWords] = useState('')
  const [trouble, setTrouble] = useState<string>()
  const [heard, setHeard] = useState<string>()
  const [seconds, setSeconds] = useState(0)
  /** Stops, and hands what there is to `keep`. */
  const rec = useRef<{ stop(): void; cancel(): void } | undefined>(undefined)
  const keep = useRef<(r: { audio?: Blob; text: string }) => Promise<void>>(async () => undefined)
  const meter = useRef<((level: number) => void) | null>(null)
  const pack = usePack()
  const sheet = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  const linked = shot && !data.log.some((e) => e.shotId === shot.id) ? shot : undefined
  const firstOnHole = linked
    ? !data.shots.some((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole && s.at < linked.at)
    : false
  const kind: LogKind = linked ? (firstOnHole ? 'tee' : 'approach') : guessKind(holeLog(data, round.id, hole), par, onTee)
  const clubName = linked?.clubName ?? club
  const about = `${KIND_NAMES[kind]}${clubName ? `, ${clubName}` : ''}`

  // Start listening as soon as the sheet opens: one tap to a note.
  const phrases = useRef(data)
  const begin = () => {
    rec.current?.cancel()
    setTrouble(undefined)
    setWords('')
    setSeconds(0)
    setStage('starting')
    if (packState() === 'ready') {
      const s: VoiceSession = startVoice({
        feature: 'note',
        phrases: phrasesFor(phrases.current),
        record: true,
        mostMs: MAX_SECONDS * 1000,
        on: {
          stage: (st) => {
            if (st === 'listening') tap(12)
            setStage(st === 'opening' ? 'starting' : st === 'listening' ? 'listening' : 'saving')
          },
          level: (l) => meter.current?.(l),
          words: setWords,
          done: (r) => {
            rec.current = undefined
            void keep.current(r)
          },
          trouble: (why) => {
            rec.current = undefined
            if (why === 'replaced') return
            setTrouble(why)
            setStage('failed')
          },
        },
      })
      rec.current = s
      return
    }
    // No speech pack yet: the phone's own recording and web speech.
    let live = true
    rec.current = { stop: () => undefined, cancel: () => { live = false } }
    startRecording(
      (t) => live && setWords(t),
      (why) => live && setTrouble(why),
    )
      .then((r) => {
        if (!live) return r.cancel()
        rec.current = {
          stop: () => {
            rec.current = undefined
            setStage('saving')
            void r.stop().then((x) => keep.current(x))
          },
          cancel: () => {
            live = false
            r.cancel()
          },
        }
        tap(12)
        setStage('listening')
      })
      .catch(() => live && setStage('failed'))
  }
  const start = useRef(begin)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    sheet.current?.focus()
    start.current()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    window.addEventListener('keydown', key)
    return () => {
      rec.current?.cancel()
      rec.current = undefined
      window.removeEventListener('keydown', key)
      prev?.focus?.()
    }
  }, [])

  useEffect(() => {
    if (stage !== 'listening') return
    const t = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [stage])
  useEffect(() => {
    if (stage === 'listening' && seconds >= MAX_SECONDS) rec.current?.stop()
  }, [seconds, stage])

  const finish = async ({ audio, text }: { audio?: Blob; text: string }) => {
    const said = text.trim()
    if (!audio && !said) {
      setTrouble('nothing')
      setStage('failed')
      return
    }
    const read = readSpoken(said)
    const id = newId('log')
    const entry: Omit<LogEntry, 'id' | 'at'> = { roundId: round.id, hole, kind, tags: read.tags }
    if (clubName) entry.club = clubName
    if (said) entry.note = said.slice(0, MAX_NOTE)
    if (read.yards !== undefined) entry.yards = read.yards
    if (audio) entry.voice = true
    if (linked) entry.shotId = linked.id
    const where = whereInRound(round, course, hole)
    if (where) Object.assign(entry, where)
    if (audio) await saveRecording(id, audio).catch(() => delete entry.voice)
    if (!entry.voice && !entry.note && !entry.tags.length) {
      setTrouble('nothing')
      setStage('failed')
      return
    }
    update((d) => addLogEntry(d, entry, Date.now(), id))
    tap()
    setWords(said)
    if (read.tags.length) setHeard(read.tags.map((t) => TAG_NAMES[t]).join(', '))
    setStage('saved')
    setTimeout(() => close.current(), 1400)
  }
  useEffect(() => {
    keep.current = finish
  })

  const failText =
    trouble && trouble in VOICE_TROUBLE ? VOICE_TROUBLE[trouble as keyof typeof VOICE_TROUBLE]
    : trouble === 'nothing' ? "Didn't catch anything. Try again a little closer to the phone."
    : trouble === 'mic-denied' ? 'The microphone is off for this app. Check Settings, Apps, Safari, Microphone, or type the note.'
    : "This phone can't record a note here. You can type it instead."

  return createPortal(
    <div className="log-backdrop" onClick={() => stage !== 'saving' && onClose()}>
      <div
        ref={sheet}
        className="log-sheet voice-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Voice note, hole ${hole}`}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="grabber" aria-hidden="true" />
        <div className="log-head">
          <button className="icon-btn close-btn" onClick={onClose} aria-label="Cancel"><CloseIcon size={16} /></button>
          <div className="stack">
            <h2 className="card-title">Voice Note</h2>
            <span className="secondary small">Hole {hole} · {about}</span>
          </div>
        </div>

        {stage === 'failed' ? (
          <p className="voice-msg" role="alert">{failText}</p>
        ) : (
          <div className="voice-live" aria-live="polite">
            {stage === 'listening' && pack.state === 'ready'
              ? <VoiceMeter feed={meter} size="large" />
              : <span className={stage === 'listening' ? 'voice-dot on' : 'voice-dot'} aria-hidden="true"><MicIcon size={28} /></span>}
            <span className="voice-state">
              {stage === 'starting' ? 'Opening the microphone…'
                : stage === 'listening' ? `Listening · 0:${String(seconds).padStart(2, '0')}`
                : stage === 'saving' ? 'Saving…'
                : 'Saved'}
            </span>
            <p className={words ? 'voice-words' : 'voice-words empty'}>
              {words || (stage === 'listening' ? 'Say what happened: "Pulled it left, ball was above my feet."' : '')}
            </p>
            {stage === 'saved' && heard && <span className="secondary small">Heard: {heard}</span>}
          </div>
        )}

        <div className="btn-row">
          {stage === 'failed' ? (
            <>
              <button className="btn-filled" onClick={() => start.current()}>Try Again</button>
              <button className="btn-tinted" onClick={onType}>Type a Note</button>
            </>
          ) : (
            <>
              <button className="btn-filled" disabled={stage !== 'listening'} onClick={() => rec.current?.stop()}>Done</button>
              <button className="btn-tinted" disabled={stage === 'saving' || stage === 'saved'} onClick={onType}>Type Instead</button>
            </>
          )}
        </div>
        <p className="footnote">
          The recording stays on this phone. The caddy reads the words for habits like &ldquo;pulled&rdquo; or
          &ldquo;chunked&rdquo;. {pack.state === 'ready' ? 'This phone turns them into text by itself.' : 'Your phone\u2019s speech recognition turns them into text. Set up Voice in Settings to do it without signal.'}
        </p>
      </div>
    </div>,
    document.body,
  )
}
