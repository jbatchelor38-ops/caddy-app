import { useEffect, useState } from 'react'
import { sayable } from '../domain/sayable'
import { chooseVoice, rankVoices } from '../domain/voices'
import { voiceLog } from './voice/log'

/**
 * The phone's own voice (the free Web Speech API: no account, nothing sent
 * anywhere by the app). The chosen voice and speed are kept on this phone
 * only, in localStorage, because every phone has different voices: a backup
 * restored on another phone shouldn't carry a voice it doesn't have.
 */
export const VOICE_KEY = 'caddy-voice'

export type SpeechSpeed = 'slow' | 'normal' | 'fast'
export interface VoicePrefs {
  voiceURI?: string
  speed: SpeechSpeed
  /** Read the answer aloud when the question was spoken. Off until you turn it on. */
  answers?: boolean
  /** Stop listening after each answer, instead of carrying on the conversation. */
  oneAtATime?: boolean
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
      ...(v.answers === true ? { answers: true } : {}),
      ...(v.oneAtATime === true ? { oneAtATime: true } : {}),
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

/** Read text aloud with the chosen voice. Returns false when the phone can't speak. */
export function speak(text: string, opts: { onEnd?: () => void; prefs?: VoicePrefs } = {}): boolean {
  const s = synth()
  if (!s || !text) return false
  s.cancel()
  const prefs = opts.prefs ?? readVoicePrefs()
  const u = new SpeechSynthesisUtterance(sayable(text))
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
    opts.onEnd?.()
  }
  u.onend = end('to the end')
  u.onerror = end('cut off')
  voiceLog('speaking')
  s.speak(u)
  return true
}

/**
 * iPhones only let a page talk once it has done so from a tap. Called as you
 * tap the microphone, so the answer a few seconds later is allowed.
 */
export function primeSpeech() {
  const s = synth()
  if (!s || s.speaking) return
  try {
    s.speak(new SpeechSynthesisUtterance(''))
  } catch {
    // The answer still shows on the screen.
  }
}

/** Longer than anyone takes to say it, for a phone that never says it has finished. */
const longest = (text: string) => 4000 + text.length * 120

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
    quiet = late > 1200 && s && !s.speaking && !s.pending ? quiet + 1 : 0
    if (quiet >= 3) return done()
    if (late > longest(text)) {
      s?.cancel()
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
  synth()?.cancel()
}
