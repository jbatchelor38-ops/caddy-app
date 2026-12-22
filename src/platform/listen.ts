import { recognizerClass } from './voiceNotes'
import type { Recognizer } from './voiceNotes'
import { synth } from './speech'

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
/** The same, on the second go: you've waited long enough. */
const AGAIN_MS = 5000
const MOST_MS = 30_000
/** Not a sound by now, on a phone that has listened before: try once more, quietly. */
const DEAF_MS = 4000
/** How long to let the last session finish before starting another. */
const LET_GO_MS = 1200
/** How long to let the phone get its sound ready. */
const READY_MS = 700

export interface Listening {
  /** Finish with what's been heard so far. */
  stop(): void
  cancel(): void
}

/**
 * On iPhone, cutting a session off with abort() can leave every later one deaf
 * (WebKit bug 321436): it starts, and never hears a word. So a session is asked
 * to stop, never aborted; the next one waits for it to finish; and from the
 * second one on, a silent utterance goes first, which others report wakes the
 * microphone up again.
 */
let letGo: Promise<void> | undefined
let used = false

/** Asks a session to finish, and remembers when it has. */
function release(rec: Recognizer) {
  let gone = () => {}
  const p = new Promise<void>((r) => { gone = r })
  const t = setTimeout(() => gone(), LET_GO_MS)
  rec.onresult = null
  rec.onerror = null
  rec.onend = () => {
    clearTimeout(t)
    gone()
  }
  try {
    rec.stop()
  } catch {
    gone()
  }
  letGo = p
  void p.then(() => {
    if (letGo === p) letGo = undefined
  })
}

/** Says nothing, silently, so the phone sets its sound up afresh. */
const wake = () => new Promise<void>((r) => {
  const s = synth()
  if (!s || typeof SpeechSynthesisUtterance === 'undefined') return r()
  const t = setTimeout(r, READY_MS)
  const u = new SpeechSynthesisUtterance('a')
  u.volume = 0
  u.rate = 2
  u.onend = u.onerror = () => {
    clearTimeout(t)
    r()
  }
  s.speak(u)
})

export function listen(on: { /** It can hear you now. */ ready?: () => void; words: (text: string) => void; done: (text: string) => void; trouble: (why: ListenTrouble) => void }): Listening | undefined {
  const Rec = recognizerClass()
  if (!Rec) {
    on.trouble('unavailable')
    return undefined
  }
  let text = ''
  let over = false
  let sound = false
  let retried = false
  let quiet: ReturnType<typeof setTimeout> | undefined
  let deaf: ReturnType<typeof setTimeout> | undefined
  let rec: Recognizer | undefined
  const end = (then?: () => void) => {
    if (over) return
    over = true
    clearTimeout(quiet)
    clearTimeout(deaf)
    clearTimeout(most)
    if (rec) release(rec)
    rec = undefined
    then?.()
  }
  const finish = () => end(() => (text ? on.done(text) : on.trouble('silent')))
  const wait = (ms: number) => {
    clearTimeout(quiet)
    quiet = setTimeout(finish, ms)
  }
  const most = setTimeout(finish, MOST_MS)

  const start = () => {
    const mine = new Rec()
    rec = mine
    mine.lang = 'en-US'
    mine.continuous = false
    mine.interimResults = true
    mine.onspeechstart = () => { sound = true }
    mine.onresult = (e) => {
      if (over) return
      sound = true
      text = Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript.trim()).join(' ').trim()
      if (text) on.words(text)
      wait(PAUSE_MS)
    }
    mine.onerror = (e) => {
      if (over) return
      if (e.error === 'not-allowed') end(() => on.trouble('denied'))
      else if (e.error === 'service-not-allowed' || e.error === 'audio-capture' || e.error === 'language-not-supported') end(() => on.trouble('unavailable'))
      else if (e.error === 'network') end(() => on.trouble('network'))
      else if (e.error === 'aborted' && again()) return
      else finish()
    }
    mine.onend = () => {
      // Already finished: there's nothing left to ask to stop.
      rec = undefined
      finish()
    }
    mine.start()
    on.ready?.()
    wait(retried ? AGAIN_MS : QUIET_MS)
    if (used && !retried) deaf = setTimeout(() => { if (!sound) again() }, DEAF_MS)
    used = true
  }
  const attempt = () => {
    try {
      start()
    } catch {
      rec = undefined
      end(() => on.trouble('unavailable'))
    }
  }
  /** After the last session has let go. */
  const fresh = async () => {
    await letGo
    if (!over) await wake()
    if (!over) attempt()
  }
  /** One more go, once, for a session that never heard a thing. */
  const again = () => {
    if (retried || over || text) return false
    retried = true
    clearTimeout(quiet)
    clearTimeout(deaf)
    if (rec) release(rec)
    rec = undefined
    void fresh()
    return true
  }

  // The first time starts inside the tap itself, which is when the phone asks for permission.
  if (used || letGo) void fresh()
  else attempt()
  return over ? undefined : { stop: finish, cancel: () => end() }
}
