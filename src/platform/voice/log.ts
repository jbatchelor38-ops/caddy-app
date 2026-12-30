/**
 * What the microphone did and when, for finding out why it stopped. Only
 * events: never the words, never the sound. Kept on this phone, the last 600
 * (about a round's worth),
 * and it goes nowhere unless you copy it yourself.
 */
export type VoiceEvent =
  | 'asked' | 'mic-granted' | 'mic-again' | 'mic-open' | 'capturing' | 'mic-closed' | 'mic-error' | 'mic-muted' | 'mic-unmuted' | 'mic-ended'
  | 'context' | 'no-samples' | 'hidden'
  | 'engine-load' | 'engine-ready' | 'engine-error' | 'engine-unload' | 'others-left-out'
  | 'task-start' | 'first-words' | 'task-end'
  | 'done' | 'trouble' | 'canceled' | 'replaced' | 'speaking' | 'spoke' | 'pack' | 'web-start' | 'web-end'

export interface VoiceLine { at: number; what: VoiceEvent; detail?: string }

const KEY = 'caddy-voice-log'
const MAX = 600
let lines: VoiceLine[] | undefined
let timer: ReturnType<typeof setTimeout> | undefined

const read = (): VoiceLine[] => {
  if (lines) return lines
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '[]') as VoiceLine[]
    lines = Array.isArray(kept) ? kept : []
  } catch {
    lines = []
  }
  return lines
}

/** `detail` is for codes, names and counts. Never put words that were spoken in it. */
export function voiceLog(what: VoiceEvent, detail?: string) {
  lines = [...read(), { at: Date.now(), what, ...(detail ? { detail } : {}) }].slice(-MAX)
  // Written once things settle, so it never gets in the way of listening.
  clearTimeout(timer)
  timer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(lines))
    } catch {
      // Storage full: it still shows until the app closes.
    }
  }, 500)
}

export const voiceLines = (): readonly VoiceLine[] => read()

/** The log as text to paste into a message. */
export function voiceReport(): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  const time = (at: number) => {
    const d = new Date(at)
    return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
  }
  return ['Caddy voice report', navigator.userAgent, ...read().map((l) => `${time(l.at)}  ${l.what}${l.detail ? `  ${l.detail}` : ''}`)].join('\n')
}
