import { stitch } from '../domain/spoken'
import type { Heard } from '../domain/spoken'
import { isIPhone, recognizerClass } from './voiceNotes'
import type { Recognizer } from './voiceNotes'
import { voiceLog } from './voice/log'

/**
 * Only until the speech pack is set up (see voice/voice.ts, which replaces
 * this): the phone's own web speech recognition.
 *
 * Listens for one sentence and hands back the words. Nothing is recorded or
 * kept: the phone's own speech recognition does the listening.
 *
 * iPhones on iOS 27 hear the first session after the app opens, then often
 * nothing until the app is closed or has rested for a minute or two (WebKit bug
 * 321436, not fixed as of December 2026). Asking a session to stop, waiting for
 * it to end by itself, and speaking out loud first were all tried on a real
 * phone, and the next session was still deaf. So on iPhone the microphone is
 * used once and then rests, and until then the keyboard's own microphone, which
 * always works, takes its place.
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
/** How long an iPhone rests between sessions. People report 45 seconds to 2 minutes. */
const REST_MS = 120_000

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
  /** Sound is coming in, not just asked for. */
  capturing?: boolean
  on?: { words: (t: string) => void; hears: () => void; ended: (why?: string) => void }
  ended: Promise<void>
}
let open: Session | undefined

// A reload doesn't clear the bug, so this lasts as long as the app is open.
const USED = 'caddy-listened'
let usedAt = 0
const lastUsed = () => {
  try {
    return usedAt || Number(sessionStorage.getItem(USED)) || 0
  } catch {
    return usedAt
  }
}
/** The phone has just been listening, here or for a Caddy Log note. */
export function markListened() {
  usedAt = Date.now()
  try {
    sessionStorage.setItem(USED, String(usedAt))
  } catch {
    // It still counts until the app reloads.
  }
}

/** This iPhone wouldn't hear another session yet, so the keyboard's microphone is the one to use. */
export function listeningRests(): boolean {
  if (!isIPhone() || (open && !open.on && !said(open))) return false
  const since = Date.now() - lastUsed()
  return since >= 0 && since < REST_MS
}

/** When the microphone is free, so the caddy's own voice doesn't cut into it. */
export const micFree = (): Promise<void> => open?.ended ?? Promise.resolve()

function begin(Rec: new () => Recognizer): Session {
  const rec = new Rec()
  let gone = () => {}
  const s: Session = { rec, heard: { before: '', now: '' }, ended: new Promise<void>((r) => { gone = r }) }
  const close = (why?: string) => {
    if (open !== s) return
    open = undefined
    voiceLog('web-end', why)
    markListened()
    rec.onresult = rec.onerror = rec.onend = rec.onaudiostart = null
    s.on?.ended(why)
    gone()
  }
  rec.lang = 'en-US'
  rec.continuous = false
  rec.interimResults = true
  const hears = () => {
    if (s.capturing) return
    s.capturing = true
    s.on?.hears()
  }
  rec.onaudiostart = hears
  rec.onresult = (e) => {
    hears()
    s.heard = stitch(s.heard, Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript.trim()).join(' ').trim())
    const text = said(s)
    if (text) s.on?.words(text)
  }
  // An error is always the end of it, though some phones never say so.
  rec.onerror = (e) => close(e.error)
  rec.onend = () => close()
  rec.start()
  voiceLog('web-start')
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

export function listen(on: On): Listening | undefined {
  const Rec = recognizerClass()
  if (!Rec) {
    on.trouble('unavailable')
    return undefined
  }
  let over = false
  let mine: Session | undefined
  let quiet: ReturnType<typeof setTimeout> | undefined
  const end = (then?: () => void) => {
    if (over) return
    over = true
    clearTimeout(quiet)
    clearTimeout(most)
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
      on.trouble(mine && isIPhone() ? 'deaf' : 'silent')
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
      hears: () => on.ready?.(),
      words: (t) => {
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
    markListened()
    if (s.capturing) on.ready?.()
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
  /** The last session is still finishing. */
  const later = async () => {
    await open?.ended
    if (!over) start()
  }

  // Canceled a moment ago and still listening: carry on with that one.
  if (open && !open.on && !said(open)) attach(open)
  // Otherwise it starts inside the tap itself, which is when the phone asks for permission.
  else if (open) void later()
  else start()
  return over ? undefined : { stop: finish, cancel: () => end(() => mine && park(mine)) }
}
