import { stitch } from '../domain/spoken'
import type { Heard } from '../domain/spoken'
import { isIPhone, recognizerClass } from './voiceNotes'
import type { Recognizer } from './voiceNotes'
import { speak, stopSpeaking } from './speech'

/**
 * Listens for one sentence and hands back the words. Nothing is recorded or
 * kept: the phone's own speech recognition does the listening.
 *
 * iPhones on iOS 27 hear the first session after the app opens, and often no
 * later one until the app is closed (WebKit bug 321436, not fixed as of
 * December 2026). What people report there:
 * - cutting a session off, with stop() or abort(), leaves the next ones deaf;
 * - speaking out loud before each session, and letting every session end by
 *   itself, keeps them working;
 * - a deaf phone comes back after about a minute, and reloading doesn't help.
 * So here a session is never cut off while it might still end by itself, the
 * caddy says a few words before every one but the first, and when the phone
 * still goes deaf the keyboard's own microphone takes over for a while.
 */
export type ListenTrouble = 'denied' | 'unavailable' | 'silent' | 'deaf' | 'network'

/** No words at all by now: it isn't hearing you. */
const QUIET_MS = 8000
/** You've stopped talking. */
const PAUSE_MS = 1800
const MOST_MS = 30_000
/** How long a session nobody is waiting on gets to end by itself, so the microphone never stays on. */
const PARK_MS = 5000
/** How long to wait for a session that was asked to stop. */
const LET_GO_MS = 1200
/** The caddy's few words, and the longest they may take. */
const GO_AHEAD = 'Go ahead, I\u2019m listening.'
const SPEAK_MS = 4000
/** A breath between speaking and listening. */
const BREATH_MS = 400
/** How long a deaf phone is left alone. */
const DEAF_MS = 60_000

export interface Listening {
  /** Finish with what's been heard so far. */
  stop(): void
  cancel(): void
}

interface On {
  /** It can hear you now. */
  ready?: () => void
  words: (text: string) => void
  done: (text: string) => void
  trouble: (why: ListenTrouble) => void
}

/** The session the phone still has open, whether or not anyone is waiting on it. */
interface Session {
  rec: Recognizer
  heard: Heard
  on?: { words: (t: string) => void; ended: (why?: string) => void }
  ended: Promise<void>
}
let open: Session | undefined
let deafAt = 0

// A reload doesn't clear the bug, so this lasts as long as the app is open.
const USED = 'caddy-listened'
let used = false
const usedBefore = () => {
  try {
    return used || sessionStorage.getItem(USED) === '1'
  } catch {
    return used
  }
}
const markUsed = () => {
  used = true
  try {
    sessionStorage.setItem(USED, '1')
  } catch {
    // It still counts until the app reloads.
  }
}

/** The phone just went deaf, so the keyboard's microphone is the better bet for now. */
export const listeningRests = () => deafAt > 0 && Date.now() - deafAt < DEAF_MS

/** When the microphone is free, so the caddy's own voice doesn't cut into it. */
export const micFree = (): Promise<void> => open?.ended ?? Promise.resolve()

function begin(Rec: new () => Recognizer): Session {
  const rec = new Rec()
  let gone = () => {}
  const s: Session = { rec, heard: { before: '', now: '' }, ended: new Promise<void>((r) => { gone = r }) }
  const close = (why?: string) => {
    if (open !== s) return
    open = undefined
    rec.onresult = rec.onerror = rec.onend = null
    s.on?.ended(why)
    gone()
  }
  rec.lang = 'en-US'
  rec.continuous = false
  rec.interimResults = true
  rec.onresult = (e) => {
    s.heard = stitch(s.heard, Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript.trim()).join(' ').trim())
    const text = said(s)
    if (text) s.on?.words(text)
  }
  // An error is always the end of it, though some phones never say so.
  rec.onerror = (e) => close(e.error)
  rec.onend = () => close()
  rec.start()
  open = s
  return s
}
const said = (s: Session) => `${s.heard.before} ${s.heard.now}`.trim()

/** Asks a session to finish now. */
function halt(s: Session) {
  if (open !== s) return
  try {
    s.rec.stop()
  } catch {
    // It had already ended.
  }
  setTimeout(() => { if (open === s) s.rec.onend?.() }, LET_GO_MS)
}
/** Nobody is waiting on it now: its words are dropped, and it gets a moment to end by itself. */
function park(s: Session) {
  s.on = undefined
  if (!isIPhone()) return halt(s)
  setTimeout(() => { if (!s.on) halt(s) }, PARK_MS)
}

/** The caddy says a few words, which is what gets an iPhone hearing again. */
const goAhead = () => new Promise<void>((r) => {
  const t = setTimeout(r, SPEAK_MS)
  const after = () => {
    clearTimeout(t)
    setTimeout(r, BREATH_MS)
  }
  if (!speak(GO_AHEAD, { onEnd: after })) after()
})

export function listen(on: On): Listening | undefined {
  const Rec = recognizerClass()
  if (!Rec) {
    on.trouble('unavailable')
    return undefined
  }
  let over = false
  let speaking = false
  let mine: Session | undefined
  let quiet: ReturnType<typeof setTimeout> | undefined
  const end = (then?: () => void) => {
    if (over) return
    over = true
    clearTimeout(quiet)
    clearTimeout(most)
    if (speaking) stopSpeaking()
    then?.()
  }
  const finish = () => {
    const text = mine ? said(mine) : ''
    end(() => {
      if (text) {
        if (mine) park(mine)
        return on.done(text)
      }
      if (mine) {
        mine.on = undefined
        halt(mine)
      }
      if (mine && isIPhone()) {
        deafAt = Date.now()
        return on.trouble('deaf')
      }
      on.trouble('silent')
    })
  }
  const most = setTimeout(finish, MOST_MS)
  const wait = (ms: number) => {
    clearTimeout(quiet)
    quiet = setTimeout(finish, ms)
  }
  const attach = (s: Session) => {
    mine = s
    s.on = {
      words: (t) => {
        deafAt = 0
        on.words(t)
        wait(PAUSE_MS)
      },
      ended: (why) => {
        if (why === 'not-allowed') end(() => on.trouble('denied'))
        else if (why === 'service-not-allowed' || why === 'audio-capture' || why === 'language-not-supported') end(() => on.trouble('unavailable'))
        else if (why === 'network') end(() => on.trouble('network'))
        else finish()
      },
    }
    markUsed()
    on.ready?.()
    wait(QUIET_MS)
  }
  const start = () => {
    try {
      attach(begin(Rec))
    } catch {
      open = undefined
      end(() => on.trouble('unavailable'))
    }
  }
  const later = async () => {
    // Only when it must: speaking inside the tap itself is what a phone allows most readily.
    if (open) await open.ended
    if (over) return
    if (isIPhone() && usedBefore()) {
      speaking = true
      await goAhead()
      speaking = false
    }
    if (!over) start()
  }

  // Canceled a moment ago and still listening: carry on with that one.
  if (open && !open.on && !said(open)) attach(open)
  // The first time starts inside the tap itself, which is when the phone asks for permission.
  else if (open || (isIPhone() && usedBefore())) void later()
  else start()
  return over ? undefined : { stop: finish, cancel: () => end(() => mine && park(mine)) }
}
