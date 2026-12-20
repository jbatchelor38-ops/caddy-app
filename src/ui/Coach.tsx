import { useEffect, useReducer, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AFTER_SHOT, breathPhase, CALM_BREATH, PRE_SHOT_ROUTINE } from '../domain/mental'
import type { ResetTip } from '../domain/mental'
import { speak, stopSpeaking, synth } from '../platform/speech'
import { ChevronLeft } from './icons'

const VOICE_KEY = 'caddy-coach-voice'
const PHASE_WORD = { in: 'Breathe in', hold: 'Hold', out: 'Breathe out', done: 'Done' } as const

function readVoiceOn(): boolean {
  try {
    return localStorage.getItem(VOICE_KEY) === '1'
  } catch {
    return false
  }
}

type Stage = 'breathe' | 'routine' | 'after'
interface Clock {
  stage: Stage
  step: number
  /** When this stage or step started, and the latest tick (ms). */
  start: number
  now: number
}
type Action = { type: 'tick' | 'next' | 'back' | 'skip' | 'again'; now: number; mode: 'routine' | 'reset' }

const lastStep = PRE_SHOT_ROUTINE.length - 1
const at = (_c: Clock, stage: Stage, step: number, now: number): Clock => ({ stage, step, start: now, now })
/** Out of the breathing: on to the routine, or to the reset's goal. */
const afterBreath = (c: Clock, a: Action) => at(c, a.mode === 'routine' ? 'routine' : 'after', 0, a.now)
const nextStep = (c: Clock, now: number) => (c.step < lastStep ? at(c, 'routine', c.step + 1, now) : at(c, 'after', c.step, now))

/** The coach's clock: breathing, then each routine step for its own time. */
function clock(c: Clock, a: Action): Clock {
  switch (a.type) {
    case 'again':
      return at(c, 'breathe', 0, a.now)
    case 'skip':
      return afterBreath(c, a)
    case 'back':
      return c.stage === 'routine' && c.step > 0 ? at(c, 'routine', c.step - 1, a.now) : c
    case 'next':
      return c.stage === 'routine' ? nextStep(c, a.now) : c
    case 'tick': {
      const t = (a.now - c.start) / 1000
      if (c.stage === 'breathe' && breathPhase(CALM_BREATH, t).phase === 'done') return afterBreath(c, a)
      if (c.stage === 'routine' && t >= PRE_SHOT_ROUTINE[c.step].seconds) return nextStep(c, a.now)
      return c.stage === 'after' ? c : { ...c, now: a.now }
    }
  }
}

/**
 * The breathing and routine coach, full screen. "routine" breathes three
 * times and then walks through the pre-shot routine at its real pace;
 * "reset" shows the tip after a bad hole and then breathes.
 */
export function Coach({ mode, tip, onClose }: { mode: 'routine' | 'reset'; tip?: ResetTip; onClose: () => void }) {
  const [c, dispatch] = useReducer(clock, undefined, () => {
    const now = performance.now()
    return { stage: 'breathe' as Stage, step: 0, start: now, now }
  })
  const act = (type: Action['type']) => dispatch({ type, now: performance.now(), mode })
  const [voice, setVoice] = useState(readVoiceOn)
  const pattern = CALM_BREATH
  const { stage, step } = c
  const elapsed = (c.now - c.start) / 1000
  const b = breathPhase(pattern, stage === 'breathe' ? elapsed : 0)
  const stepT = stage === 'routine' ? elapsed : 0
  const current = PRE_SHOT_ROUTINE[step]
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (stage === 'after') return
    const id = setInterval(() => dispatch({ type: 'tick', now: performance.now(), mode }), 200)
    return () => clearInterval(id)
  }, [stage, mode])

  // The screen behind can re-render (GPS, weather): keep the latest close without restarting this.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  useEffect(() => {
    close.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      stopSpeaking()
    }
  }, [])

  // Spoken cues, when turned on: a word at each change, not a lecture.
  const said = useRef('')
  useEffect(() => {
    if (!voice) return
    const cue = stage === 'breathe' ? `${b.phase}-${b.breath}` : stage === 'routine' ? `step-${step}` : 'after'
    if (said.current === cue) return
    said.current = cue
    const words =
      stage === 'breathe'
        ? b.phase === 'in' ? 'Breathe in' : b.phase === 'out' ? 'and out' : b.phase === 'hold' ? 'hold' : ''
        : stage === 'routine'
          ? current?.cue ?? ''
          : mode === 'routine' ? 'Give it ten seconds, then let it go.' : tip?.goal ?? ''
    if (words) speak(words)
  }, [voice, stage, b.phase, b.breath, step, current, mode, tip])

  const toggleVoice = () => {
    const on = !voice
    setVoice(on)
    said.current = ''
    if (!on) stopSpeaking()
    try {
      localStorage.setItem(VOICE_KEY, on ? '1' : '0')
    } catch {
      // Private mode: it just won't be remembered.
    }
  }
  const again = () => {
    said.current = ''
    act('again')
  }

  // The circle grows on the breath in and shrinks on the breath out, over the breath's own length.
  // Starts small for a moment, so the first breath in grows too.
  const big = elapsed > 0.1 && (b.phase === 'in' || b.phase === 'hold')
  const dur = b.phase === 'in' ? pattern.inhale : b.phase === 'out' ? pattern.exhale : 0.3
  const title = mode === 'reset' ? tip?.title ?? 'Reset' : 'Pre-shot routine'

  // On the body, so a glass panel behind (which traps fixed things inside it) can't box it in.
  return createPortal(
    <div className="coach" role="dialog" aria-modal="true" aria-label={title}>
      <div className="coach-bar">
        <button ref={close} className="text-btn" onClick={onClose}><ChevronLeft size={22} /> Done</button>
        {synth() && (
          <button className="text-btn coach-voice" aria-pressed={voice} onClick={toggleVoice}>
            {voice ? 'Voice On' : 'Voice Off'}
          </button>
        )}
      </div>
      <div className="coach-body">
        <span className="eyebrow">{title}</span>
        {mode === 'reset' && tip && stage !== 'after' && <p className="coach-tip">{tip.text}</p>}

        {stage === 'breathe' && (
          <>
            <div className="breath" aria-hidden="true">
              <div className={big ? 'breath-ring big' : 'breath-ring'} style={{ transitionDuration: `${dur}s` }} />
              <span className="breath-count">{b.left || ''}</span>
            </div>
            <p className="coach-cue" role="status" aria-live="polite">{PHASE_WORD[b.phase]}</p>
            <p className="secondary coach-sub">
              Breath {Math.min(b.breath, pattern.breaths)} of {pattern.breaths}: in for {pattern.inhale}, out for {pattern.exhale}.
              The long breath out is what calms you down.
            </p>
            <button className="btn-tinted" onClick={() => act('skip')}>Skip</button>
          </>
        )}

        {stage === 'routine' && current && (
          <>
            <ol className="routine-steps">
              {PRE_SHOT_ROUTINE.map((s, i) => (
                <li key={s.cue} className={i === step ? 'now' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
                  <span className="routine-num">{i + 1}</span>
                  <span className="stack">
                    <b>{s.cue}</b>
                    {i === step && <span className="routine-how">{s.how}</span>}
                  </span>
                </li>
              ))}
            </ol>
            <div className="routine-bar" aria-hidden="true">
              <div style={{ width: `${Math.min(100, (stepT / current.seconds) * 100)}%` }} />
            </div>
            <div className="btn-row">
              <button className="btn-tinted" disabled={step === 0} onClick={() => act('back')}>Back</button>
              <button className="btn-filled" onClick={() => act('next')}>Next</button>
            </div>
          </>
        )}

        {stage === 'after' && (
          <>
            {mode === 'routine' ? (
              <>
                <p className="coach-cue">After the shot</p>
                <p className="coach-tip">{AFTER_SHOT}</p>
                <p className="secondary coach-sub">
                  The whole routine takes about {PRE_SHOT_ROUTINE.reduce((a, s) => a + s.seconds, 0)} seconds. Use the same one on the range so it&rsquo;s automatic on the course.
                </p>
              </>
            ) : (
              <>
                <p className="coach-cue">{tip?.goal ?? 'Next hole: one shot at a time.'}</p>
                {tip && <p className="coach-tip">{tip.text}</p>}
              </>
            )}
            <div className="btn-row">
              <button className="btn-tinted" onClick={again}>{mode === 'routine' ? 'Again' : 'Breathe Again'}</button>
              <button className="btn-filled" onClick={onClose}>Done</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
