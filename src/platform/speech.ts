import { useEffect, useState } from 'react'
import { FIRST_NATURAL, isNaturalId } from '../domain/naturalVoices'
import type { NaturalId } from '../domain/naturalVoices'
import { sayable } from '../domain/sayable'
import { chooseVoice, rankVoices } from '../domain/voices'
import { closedOnIt, naturalBusy, pauseSound, primeNatural, putOffNatural, sayNatural, stopNatural, warmNatural } from './natural/natural'
import { checkNatural, naturalState } from './natural/pack'
import { voiceLog } from './voice/log'

/**
 * How the caddy talks: with the natural voice once it's downloaded (see
 * natural/), otherwise with the phone's own (the free Web Speech API: no account, nothing sent
 * anywhere by the app). The chosen voice and speed are kept on this phone
 * only, in localStorage, because every phone has different voices: a backup
 * restored on another phone shouldn't carry a voice it doesn't have.
 */
export const VOICE_KEY = 'caddy-voice'

export type SpeechSpeed = 'slow' | 'normal' | 'fast'
export interface VoicePrefs {
  voiceURI?: string
  /** Which natural voice, or 'off' for the phone's own even when there's a natural one. */
  natural?: NaturalId | 'off'
  /** The app closed while the natural voice was talking, so it was turned off. */
  tooMuch?: boolean
  speed: SpeechSpeed
  /** Read the answer aloud when the question was spoken. Off until you turn it on. */
  answers?: boolean
  /** Stop listening after each answer, instead of carrying on the conversation. */
  oneAtATime?: boolean
  /** Don't say the shot when you tap At My Ball. */
  quietAtBall?: boolean
}

/** A touch under 1 sounds calmer, like a caddy talking, not a phone reading. */
export const RATES: Record<SpeechSpeed, number> = { slow: 0.85, normal: 0.96, fast: 1.08 }

export const synth = (): SpeechSynthesis | undefined =>
  typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined

export function readVoicePrefs(): VoicePrefs {
  try {
    const v = JSON.parse(localStorage.getItem(VOICE_KEY) ?? '{}') as Partial<VoicePrefs>
    return {
      voiceURI: typeof v.voiceURI === 'string' ? v.voiceURI : undefined,
      speed: v.speed === 'slow' || v.speed === 'fast' ? v.speed : 'normal',
      ...(v.natural === 'off' || isNaturalId(v.natural) ? { natural: v.natural } : {}),
      ...(v.tooMuch === true ? { tooMuch: true } : {}),
      ...(v.answers === true ? { answers: true } : {}),
      ...(v.oneAtATime === true ? { oneAtATime: true } : {}),
      ...(v.quietAtBall === true ? { quietAtBall: true } : {}),
    }
  } catch {
    return { speed: 'normal' }
  }
}

export function saveVoicePrefs(p: VoicePrefs) {
  try {
    localStorage.setItem(VOICE_KEY, JSON.stringify(p))
  } catch {
    // Private mode or storage full: the default voice still works.
  }
}

// Known by the first time it's needed. If the phone closed the app on it last
// time, the phone's own voice takes over until you pick it again.
if (typeof window !== 'undefined') {
  void checkNatural()
  if (closedOnIt()) {
    voiceLog('engine-error', 'natural closed the app')
    saveVoicePrefs({ ...readVoicePrefs(), natural: 'off', tooMuch: true })
  }
}

/** The phone's English voices, best first. iPhones load them a moment after the page. */
export function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => rankVoices(synth()?.getVoices() ?? []))
  useEffect(() => {
    const s = synth()
    if (!s) return
    const load = () => setVoices(rankVoices(s.getVoices()))
    load()
    s.addEventListener?.('voiceschanged', load)
    // Some iPhones never fire voiceschanged: look again shortly.
    const t = window.setTimeout(load, 600)
    return () => {
      s.removeEventListener?.('voiceschanged', load)
      window.clearTimeout(t)
    }
  }, [])
  return voices
}

/** The natural voice's own pace is a touch slow, so its normal is a little over 1. */
const NATURAL_RATES: Record<SpeechSpeed, number> = { slow: 0.92, normal: 1.05, fast: 1.18 }

/** The natural voice that talks, once one is on this phone and it wasn't turned down. */
export const naturalChoice = (p: VoicePrefs): NaturalId | undefined =>
  naturalState() !== 'ready' || p.natural === 'off' ? undefined : p.natural ?? FIRST_NATURAL

/** Read text aloud with the chosen voice. Returns false when the phone can't speak. */
export function speak(text: string, opts: { onEnd?: () => void; prefs?: VoicePrefs } = {}): boolean {
  if (!text) return false
  stopSpeaking()
  const prefs = opts.prefs ?? readVoicePrefs()
  const voice = naturalChoice(prefs)
  if (!voice) return speakPhone(sayable(text), prefs, opts.onEnd)
  sayNatural(sayable(text), {
    voice,
    speed: NATURAL_RATES[prefs.speed],
    onEnd: () => opts.onEnd?.(),
    onFail: (left) => {
      if (!speakPhone(left, prefs, opts.onEnd)) opts.onEnd?.()
    },
  })
  return true
}

function speakPhone(words: string, prefs: VoicePrefs, onEnd?: () => void): boolean {
  const s = synth()
  if (!s || !words) return false
  const u = new SpeechSynthesisUtterance(words)
  const v = chooseVoice(s.getVoices(), prefs.voiceURI)
  if (v) u.voice = v
  u.lang = v?.lang ?? 'en-US'
  u.rate = RATES[prefs.speed]
  u.pitch = 1
  let over = false
  const end = (how: string) => () => {
    if (over) return
    over = true
    voiceLog('spoke', how)
    onEnd?.()
  }
  u.onend = end('to the end')
  u.onerror = end('cut off')
  voiceLog('speaking')
  s.speak(u)
  return true
}

let primed = false
/**
 * iPhones only let a page talk once it has done so from a tap. Called as you
 * tap the microphone, so the answer a few seconds later is allowed.
 */
export function primeSpeech() {
  if (naturalChoice(readVoicePrefs())) primeNatural()
  const s = synth()
  if (!s || s.speaking || primed) return
  try {
    s.speak(new SpeechSynthesisUtterance(''))
    // Once is enough, and every extra one is in the microphone's way.
    primed = true
  } catch {
    // The answer still shows on the screen.
  }
}

/** Opens the natural voice ahead of time, when that's the one that talks. */
export function warmSpeech() {
  if (readVoicePrefs().natural !== 'off') warmNatural()
}
/** You're about to talk: opening the voice and the microphone at once is too much for a phone. */
export const putOffWarming = () => putOffNatural()
/** The speaker goes quiet before the microphone opens. */
export const makeWayForMic = () => pauseSound()

/** Longer than anyone takes to say it, for a phone that never says it has finished. */
const longest = (text: string) => 4000 + text.length * 120 + (naturalState() === 'ready' ? 15_000 : 0)

/**
 * Reads it aloud, then carries on exactly once, even on a phone that forgets
 * to say it's done or can't speak at all. Returns a way to call it off, after
 * which nothing more happens.
 */
export function speakThen(text: string, then: () => void): () => void {
  let over = false
  let quiet = 0
  const began = Date.now()
  const stop = () => {
    over = true
    clearInterval(watch)
  }
  const done = () => {
    if (over) return
    stop()
    then()
  }
  const watch = setInterval(() => {
    const s = synth()
    const late = Date.now() - began
    quiet = late > 1200 && !naturalBusy() && s && !s.speaking && !s.pending ? quiet + 1 : 0
    if (quiet >= 3) return done()
    if (late > longest(text)) {
      stopSpeaking()
      done()
    }
  }, 250)
  if (!speak(text, { onEnd: done })) setTimeout(done, 0)
  return () => {
    if (over) return
    stop()
    stopSpeaking()
  }
}

export function stopSpeaking() {
  stopNatural()
  synth()?.cancel()
}
