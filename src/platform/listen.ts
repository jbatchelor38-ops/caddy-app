import { recognizerClass } from './voiceNotes'
import type { Recognizer } from './voiceNotes'

/**
 * Listens for one sentence and hands back the words. Nothing is recorded or
 * kept: the phone's own speech recognition does the listening.
 *
 * iPhones differ. In some versions a Home Screen app can't listen, and in some
 * the recognizer goes quiet without ever saying so (WebKit bugs 225298 and
 * 321436), so every wait here has an end, and the caller always offers typing,
 * where the keyboard's own microphone key works.
 */
export type ListenTrouble = 'denied' | 'unavailable' | 'silent' | 'network'

/** No words at all by now: it isn't hearing you. */
const QUIET_MS = 8000
/** You've stopped talking. */
const PAUSE_MS = 1800
const MOST_MS = 30_000

export interface Listening {
  /** Finish with what's been heard so far. */
  stop(): void
  cancel(): void
}

export function listen(on: { words: (text: string) => void; done: (text: string) => void; trouble: (why: ListenTrouble) => void }): Listening | undefined {
  const Rec = recognizerClass()
  if (!Rec) {
    on.trouble('unavailable')
    return undefined
  }
  let text = ''
  let over = false
  let quiet: ReturnType<typeof setTimeout> | undefined
  let rec: Recognizer | undefined
  const end = (then?: () => void) => {
    if (over) return
    over = true
    clearTimeout(quiet)
    clearTimeout(most)
    try {
      rec?.abort()
    } catch {
      // Already stopped.
    }
    then?.()
  }
  const finish = () => end(() => (text ? on.done(text) : on.trouble('silent')))
  const wait = (ms: number) => {
    clearTimeout(quiet)
    quiet = setTimeout(finish, ms)
  }
  const most = setTimeout(finish, MOST_MS)
  try {
    rec = new Rec()
    rec.lang = 'en-US'
    rec.continuous = false
    rec.interimResults = true
    rec.onresult = (e) => {
      if (over) return
      text = Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript.trim()).join(' ').trim()
      if (text) on.words(text)
      wait(PAUSE_MS)
    }
    rec.onerror = (e) => {
      if (over) return
      if (e.error === 'not-allowed') end(() => on.trouble('denied'))
      else if (e.error === 'service-not-allowed' || e.error === 'audio-capture' || e.error === 'language-not-supported') end(() => on.trouble('unavailable'))
      else if (e.error === 'network') end(() => on.trouble('network'))
      else finish()
    }
    rec.onend = finish
    rec.start()
    wait(QUIET_MS)
  } catch {
    end(() => on.trouble('unavailable'))
    return undefined
  }
  return { stop: finish, cancel: () => end() }
}
