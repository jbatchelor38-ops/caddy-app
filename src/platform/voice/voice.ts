import { makeWayForMic, stopSpeaking } from '../speech'
import { vosk } from './engine'
import type { EngineTask, SpeechEngine } from './engine'
import { voiceLog } from './log'
import { openMic } from './mic'
import type { Mic, MicProblem } from './mic'

/**
 * The one place that listens. Every feature that wants the microphone asks
 * here, so there is never more than one session: a new one ends the last, the
 * caddy stops talking first, and the microphone is let go of the moment
 * listening ends, however it ends. It never starts itself again.
 */

/** `listening` means sound from the microphone is arriving, not that it was asked for. */
export type VoiceStage = 'opening' | 'listening' | 'working'
export type VoiceTrouble = MicProblem | 'silent' | 'unclear' | 'engine' | 'background' | 'replaced'

export interface VoiceSession {
  /** That's all: work out what was said. */
  stop(): void
  /** Forget it. The microphone is let go of right away. */
  cancel(): void
}

export interface VoiceAsk {
  /** Which part of the app is asking, for the voice report. */
  feature: 'ask' | 'note' | 'check'
  phrases: string[]
  /** Keep a recording too, from the same microphone. */
  record?: boolean
  /** Ends by itself when you stop talking. Off for a note, which ends with Done. */
  handsFree?: boolean
  mostMs?: number
  /** Extra waiting after a pause, going by what's been said so far. */
  moreMs?: (words: string) => number
  on: {
    stage: (s: VoiceStage) => void
    /** How loud it is now, 0 to 1, many times a second. */
    level?: (l: number) => void
    words?: (text: string) => void
    /** `text` can be empty only when there's a recording. */
    done: (r: { text: string; audio?: Blob }) => void
    trouble: (why: VoiceTrouble) => void
  }
}

/** The engine writes everything in small letters. */
export const asSentence = (t: string) => t.replace(/\bi\b/g, 'I').replace(/^./, (c) => c.toUpperCase())

const NOTHING_MS = 8000
/** You've stopped: the words haven't changed for this long and it's quiet. */
const PAUSE_MS = 1300
/** The words haven't changed for this long, even with noise around you. */
const NOISY_PAUSE_MS = 3000
/** You've stopped, though someone farther away hasn't. */
const OTHERS_PAUSE_MS = 1600
/** About 10 decibels: this far below you is someone else. */
const FARTHER = 0.22
const MOST_MS = 20_000
/** Working out the words, counting the engine's first start. */
const WORK_MS = 15_000
/** A resting engine gives its memory back to the map. */
const REST_MS = 180_000

let current: { cancel(): void; replaced(): void } | undefined
let released: Promise<void> = Promise.resolve()
let resting: ReturnType<typeof setTimeout> | undefined
let engine: SpeechEngine = vosk
export const useEngine = (e: SpeechEngine) => {
  engine = e
}

export const voiceBusy = () => Boolean(current)
/** When the caddy may talk: the microphone is off, and the phone has had a moment to switch back to its speaker. */
export const micFree = (): Promise<void> => released.then(() => new Promise((r) => { setTimeout(r, 200) }))

/** Gets the engine ready while you're reaching for the button. */
export function warmVoice() {
  clearTimeout(resting)
  engine.warm()
  rest()
}
const rest = () => {
  clearTimeout(resting)
  resting = setTimeout(() => {
    if (!current) engine.rest()
  }, REST_MS)
}
/** Only what's known to matter in the background: a phone keeps a small app alive longer. */
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && !current) engine.rest()
  })
}

/** Call it straight from a tap. */
export function startVoice(ask: VoiceAsk): VoiceSession {
  current?.replaced()
  clearTimeout(resting)
  stopSpeaking()
  makeWayForMic()
  voiceLog('asked', ask.feature)

  const askedAt = performance.now()
  let stage: VoiceStage = 'opening'
  let over = false
  let mic: Mic | undefined
  let task: EngineTask | undefined
  let recorder: MediaRecorder | undefined
  const chunks: Blob[] = []
  let audio: Promise<Blob | undefined> = Promise.resolve(undefined)
  let text = ''
  let changed = 0
  let began = 0
  let floor = 1
  let loud = 0
  /** The loudest voice so far, and when it was last heard. */
  let you = 0
  let youAt = 0
  let before = 0
  let heardSomething = false
  let work: ReturnType<typeof setTimeout> | undefined
  let tick: ReturnType<typeof setInterval> | undefined
  let opening: { close(): void } | undefined
  let free = () => {}
  released = new Promise((r) => { free = r })

  const go = (s: VoiceStage) => {
    stage = s
    ask.on.stage(s)
  }
  const letGo = () => {
    clearInterval(tick)
    opening?.close()
    free()
  }
  /** The end, once, whichever way it came. */
  const end = (then?: () => void) => {
    if (over) return
    over = true
    clearTimeout(work)
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    letGo()
    document.removeEventListener('visibilitychange', hidden)
    if (current === me) current = undefined
    rest()
    then?.()
  }
  const trouble = (why: VoiceTrouble) => {
    if (over) return
    task?.drop()
    voiceLog('trouble', why)
    end(() => ask.on.trouble(why))
  }
  const finishRecording = () => {
    if (!recorder || recorder.state === 'inactive') return
    const r = recorder
    audio = new Promise((res) => {
      const got = () => res(chunks.length ? new Blob(chunks, { type: r.mimeType || chunks[0].type }) : undefined)
      r.onstop = got
      // Some phones never say so.
      setTimeout(got, 2000)
      r.stop()
    })
  }
  const complete = async (said: string) => {
    const blob = await audio
    if (over) return
    if (!said && !blob) return trouble(heardSomething ? 'unclear' : 'silent')
    voiceLog('done', `${said ? said.split(' ').length : 0} words${blob ? ', recording' : ''}`)
    end(() => ask.on.done({ text: asSentence(said), ...(blob ? { audio: blob } : {}) }))
  }
  const stop = () => {
    if (over || stage === 'working') return
    if (stage === 'opening') return me.cancel()
    finishRecording()
    go('working')
    // The microphone goes off now; the words follow in a moment.
    letGo()
    voiceLog('task-end')
    if (!task) return void complete(text)
    task.finish()
    work = setTimeout(() => {
      voiceLog('engine-error', 'too slow')
      task?.drop()
      engine.rest()
      if (text || chunks.length) void complete(text)
      else trouble('engine')
    }, WORK_MS)
  }
  const me = {
    stop,
    cancel: () => {
      if (over) return
      task?.drop()
      voiceLog('canceled', stage)
      end()
    },
    replaced: () => {
      if (over) return
      task?.drop()
      voiceLog('replaced')
      end(() => ask.on.trouble('replaced'))
    },
  }
  const hidden = () => {
    if (document.visibilityState !== 'hidden' || over) return
    voiceLog('hidden')
    // Asking for permission can hide the page for a moment on some phones.
    if (stage === 'opening') return
    // What was already said still counts.
    if (stage === 'listening') {
      if (text || ask.record) stop()
      else trouble('background')
    }
  }

  const check = () => {
    if (stage !== 'listening') return
    const now = performance.now()
    if (now - began > (ask.mostMs ?? MOST_MS)) return stop()
    if (!ask.handsFree) return
    // Until the engine has started there are no words to go by, only how loud it is.
    const since = Math.max(changed, engine.ready() ? 0 : loud)
    const quiet = now - loud > 700
    // Telling a longer story, you stop to think.
    const more = ask.moreMs?.(text) ?? 0
    if (since && ((quiet && now - since > PAUSE_MS + more) || now - since > NOISY_PAUSE_MS + more)) stop()
    // Someone else can keep the words coming after you're done.
    else if (since && now - youAt > OTHERS_PAUSE_MS + more) stop()
    else if (!since && now - began > NOTHING_MS) stop()
  }

  current = me
  document.addEventListener('visibilitychange', hidden)
  go('opening')
  opening = openMic({
    sound: (samples, level) => {
      if (over || stage === 'working') return
      const now = performance.now()
      if (stage === 'opening') {
        began = now
        voiceLog('capturing', `${Math.round(now - askedAt)} ms after the tap`)
        go('listening')
      }
      // The quietest it has been is the background; speech stands well above it.
      floor = Math.min(floor + 0.002, Math.max(level, 0.02))
      if (level > floor + 0.18) {
        loud = now
        heardSomething = true
      }
      // Two loud pieces in a row are a voice; one can be a click.
      you = Math.max(you, Math.min(level, before))
      if (level > you - FARTHER) youAt = now
      before = level
      ask.on.level?.(Math.min(1, level))
      task?.sound(samples)
    },
    problem: (why) => {
      // Cut off after you'd said something: use it. A note keeps its recording, too.
      if (why === 'interrupted' && stage === 'listening' && (text || ask.record)) stop()
      else trouble(why)
    },
  }, (m) => {
    if (over) return
    mic = m
    if (ask.record && typeof MediaRecorder !== 'undefined') {
      try {
        const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t))
        recorder = new MediaRecorder(mic.stream, type ? { mimeType: type } : undefined)
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data)
        }
        recorder.start()
      } catch {
        // The words are still worth having.
        recorder = undefined
      }
    }
    voiceLog('task-start', engine.ready() ? 'engine ready' : 'engine loading')
    task = engine.task({ rate: m.rate, phrases: ask.phrases, nearest: Boolean(ask.handsFree) }, {
      words: (t) => {
        if (over || !t || t === text) return
        if (!text) voiceLog('first-words')
        text = t
        changed = performance.now()
        heardSomething = true
        ask.on.words?.(asSentence(t))
      },
      final: (t) => void complete(t),
      broken: () => {
        task = undefined
        if (chunks.length || recorder) {
          // The recording is still good without the words.
          if (stage === 'working') void complete(text)
          return
        }
        trouble('engine')
      },
    })
    tick = setInterval(check, 100)
  })
  // It failed before it even began.
  if (over) opening.close()
  return me
}
