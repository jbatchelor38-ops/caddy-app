import { NATURAL_VOICES } from '../../domain/naturalVoices'
import type { NaturalId } from '../../domain/naturalVoices'
import { numbersAsWords, spokenPieces } from '../../domain/spokenNumbers'
import { voiceLog } from '../voice/log'
import type { FromNatural, ToNatural } from './natural.worker'
import { checkNatural, keptAs, NATURAL_CACHE, NATURAL_FILES, naturalState, removeNatural } from './pack'

/**
 * Says things with the natural voice: works them out a sentence at a time in
 * the background, and plays each as it's ready. Whenever it can't (the phone
 * won't play sound, or it's too slow), it hands back what's left to say, so
 * the phone's own voice can say it instead.
 */
const RATE = 44100
/** The pause between sentences. */
const GAP = 0.22
/** Nothing to hear by now: the phone's own voice says it. Longer while it's still opening. */
const FIRST_MS = 7000
const OPENING_MS = 14_000
/** A resting voice gives its memory back to the map. */
const REST_MS = 180_000
/** Short things said often ("5 Iron.") are kept, so they're instant next time. */
const KEEP = 60
const KEEP_SECONDS = 4

let worker: Worker | undefined
let loaded = false
let began = 0
let failedStarts = 0
let pausing: ReturnType<typeof setTimeout> | undefined
let resting: ReturnType<typeof setTimeout> | undefined
let ctx: AudioContext | undefined
const kept = new Map<string, Float32Array<ArrayBuffer>>()

interface Job {
  id: number
  got: (index: number, sound: Float32Array<ArrayBuffer>) => void
  fail: (why: string) => void
  stop: () => void
}
let job: Job | undefined
let count = 0

/**
 * It takes a lot of memory, and a phone that runs out closes the page with no
 * warning. A mark is left while it's open, so the app can tell that happened.
 */
const MARK = 'caddy-natural-open'
const mark = (on: boolean) => {
  try {
    if (on) localStorage.setItem(MARK, '1')
    else localStorage.removeItem(MARK)
  } catch {
    // Private mode: no mark, so nothing to tell.
  }
}
/** The app closed while the natural voice was open, last time. Tells once. */
export function closedOnIt(): boolean {
  try {
    const was = localStorage.getItem(MARK) === '1'
    mark(false)
    return was
  } catch {
    return false
  }
}

const session = (type: 'playback' | 'auto') => {
  // Heard even with the phone on silent, as you'd want after asking out loud.
  const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession
  try {
    if (s && s.type !== type) s.type = type
  } catch {
    // Not allowed here: the phone works it out by itself.
  }
}

function quit(why: string) {
  if (!worker) return
  worker.terminate()
  worker = undefined
  loaded = false
  mark(false)
  voiceLog('engine-unload', `natural ${why}`)
}
function broken(why: string) {
  voiceLog('engine-error', `natural ${why}`)
  failedStarts = loaded ? 0 : failedStarts + 1
  quit('broken')
  // It can't be opened: offer the download fresh.
  if (why === 'pack-missing' || failedStarts >= 3) {
    failedStarts = 0
    void removeNatural()
  }
  job?.fail(why)
}

const post = (m: ToNatural) => worker?.postMessage(m)
const rest = () => {
  clearTimeout(resting)
  resting = setTimeout(() => {
    if (!job) quit('resting')
  }, REST_MS)
}

/** Gets it ready to talk, while you're still asking. */
export function warmNatural() {
  if (naturalState() === 'checking') void checkNatural().then(() => naturalState() === 'ready' && warmNatural())
  if (naturalState() !== 'ready') return
  rest()
  if (worker) return
  began = performance.now()
  voiceLog('engine-load', 'natural')
  mark(true)
  worker = new Worker(new URL('./natural.worker.ts', import.meta.url), { type: 'module' })
  worker.onerror = (e) => broken(`worker ${e.message ?? ''}`.trim())
  worker.onmessage = (e: MessageEvent<FromNatural>) => {
    const m = e.data
    if (m.is === 'ready') {
      loaded = true
      failedStarts = 0
      voiceLog('engine-ready', `natural ${Math.round(performance.now() - began)} ms`)
    } else if (m.is === 'broken') broken(m.why)
    else if (job?.id === m.job) {
      if (m.index === 0) voiceLog('speaking', `natural pace ${m.pace.toFixed(2)}`)
      job.got(m.index, m.sound)
    }
  }
  const files = Object.fromEntries(NATURAL_FILES.map((f) => [f.name, keptAs(f)])) as Extract<ToNatural, { do: 'load' }>['files']
  post({ do: 'load', cache: NATURAL_CACHE, files })
}
/** Still opening, with nothing to say yet: it can wait until the microphone is on. */
export function putOffNatural() {
  if (worker && !loaded && !job) quit('put off')
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') {
      // Still open from before, if it was talking when the phone locked.
      if (!job) dropSound()
      return void (worker && mark(true))
    }
    // Closing the app, or the phone doing it in the background, is nothing unusual.
    mark(false)
    if (job) return
    quit('hidden')
    // One that's open while the phone locks can come back stuck, and hold up the microphone with it.
    dropSound()
  })
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => mark(false))
}

/** Lets go of the speaker. The next thing to say opens a new one. */
export function dropSound() {
  const c = ctx
  ctx = undefined
  void c?.close().catch(() => undefined)
}
/** The speaker runs only while there's something to say, so it's never in the microphone's way. */
export function pauseSound() {
  clearTimeout(pausing)
  if (ctx?.state === 'running' || ctx?.state === 'suspended') void ctx.suspend().catch(() => undefined)
  else if (ctx) dropSound()
}

/**
 * Call it from a tap: iPhones only let a page make sound once it has started
 * from one. It only opens the speaker: getting the voice itself ready is a lot
 * of work, and the microphone goes first.
 */
export function primeNatural() {
  if (naturalState() !== 'ready') return
  try {
    if (!ctx || ctx.state === 'closed') ctx = new AudioContext()
    void ctx.resume().catch(() => undefined)
  } catch {
    ctx = undefined
  }
}

/** Playing again. A context the microphone or a call interrupted may never run again, so then a new one gets a try. */
async function playing(): Promise<AudioContext | undefined> {
  for (let i = 0; i < 2; i++) {
    if (!ctx || ctx.state === 'closed') ctx = new AudioContext()
    const c = ctx
    if (c.state === 'running') return c
    await Promise.race([c.resume().catch(() => undefined), new Promise((r) => { setTimeout(r, i ? 600 : 1500) })])
    if ((c.state as string) === 'running') return c
    voiceLog('context', `natural ${c.state}`)
    void c.close().catch(() => undefined)
    ctx = undefined
  }
  return undefined
}

export const naturalBusy = () => Boolean(job)
export const stopNatural = () => job?.stop()

/** `onFail` is given what hasn't been said yet. Exactly one of `onEnd` and `onFail` is called; stopping it counts as the end. */
export function sayNatural(text: string, o: { voice: NaturalId; speed: number; onEnd: () => void; onFail: (left: string) => void }): void {
  stopNatural()
  // In case this is the first thing to need sound since the tap.
  warmNatural()
  primeNatural()
  const pieces = spokenPieces(numbersAsWords(text))
  const id = ++count
  const keyOf = (i: number) => `${o.voice} ${o.speed} ${pieces[i]}`
  const sounds: (Float32Array<ArrayBuffer> | undefined)[] = pieces.map((_, i) => kept.get(keyOf(i)))
  /** The ones to work out. */
  const missing = pieces.flatMap((_, i) => (sounds[i] ? [] : [i]))
  const asked = performance.now()
  const playingNow = new Set<AudioBufferSourceNode>()
  let over = false
  let next = 0
  let finished = 0
  let free = 0
  let out: AudioContext | undefined
  let late: ReturnType<typeof setTimeout> | undefined

  const close = () => {
    if (over) return false
    over = true
    clearTimeout(late)
    playingNow.forEach((n) => {
      n.onended = null
      try {
        n.stop()
      } catch {
        // It never started.
      }
    })
    if (out) out.onstatechange = null
    if (job?.id === id) job = undefined
    post({ do: 'stop' })
    // Not right away: there may be something else to say.
    clearTimeout(pausing)
    pausing = setTimeout(() => {
      if (!job) pauseSound()
    }, 1000)
    session('auto')
    rest()
    return true
  }
  const fail = (why: string) => {
    const left = pieces.slice(finished).join(' ')
    if (!close()) return
    voiceLog('spoke', `natural gave up: ${why}`)
    o.onFail(left)
  }
  const waitFor = (ms: number, why: string) => {
    clearTimeout(late)
    late = setTimeout(() => fail(why), ms)
  }
  const play = () => {
    if (over || !out) return
    while (next < pieces.length && sounds[next]) {
      const sound = sounds[next] as Float32Array<ArrayBuffer>
      const buffer = out.createBuffer(1, sound.length, RATE)
      buffer.copyToChannel(sound, 0)
      const node = out.createBufferSource()
      node.buffer = buffer
      node.connect(out.destination)
      const at = Math.max(out.currentTime + 0.02, free + (next ? GAP : 0))
      if (next === 0) voiceLog('speaking', `natural after ${Math.round(performance.now() - asked)} ms`)
      free = at + buffer.duration
      playingNow.add(node)
      node.onended = () => {
        playingNow.delete(node)
        finished++
        if (finished === pieces.length) {
          if (!close()) return
          voiceLog('spoke', 'natural to the end')
          o.onEnd()
        }
      }
      node.start(at)
      next++
      // The next one, or the end of this one, by then.
      waitFor((free - out.currentTime) * 1000 + FIRST_MS, 'stuck')
    }
  }

  job = {
    id,
    got: (i, sound) => {
      // Indexes count only the ones it was asked to work out.
      const at = missing[i]
      sounds[at] = sound
      if (sound.length < KEEP_SECONDS * RATE) {
        kept.set(keyOf(at), sound)
        if (kept.size > KEEP) kept.delete(kept.keys().next().value as string)
      }
      play()
    },
    fail,
    stop: () => {
      if (!close()) return
      voiceLog('spoke', 'natural stopped')
      setTimeout(o.onEnd)
    },
  }
  if (!pieces.length) return void setTimeout(() => close() && o.onEnd())
  if (!worker) return void setTimeout(() => fail('not ready'))
  waitFor(loaded ? FIRST_MS : OPENING_MS, 'too slow')
  const which = NATURAL_VOICES.find((v) => v.id === o.voice)?.at ?? NATURAL_VOICES[0].at
  if (missing.length) post({ do: 'say', job: id, pieces: missing.map((i) => pieces[i]), voice: which, speed: o.speed })
  session('playback')
  void playing().then((c) => {
    if (over) return
    if (!c) return fail('no sound')
    out = c
    c.onstatechange = () => {
      if ((c.state as string) !== 'running') fail(`context ${c.state}`)
    }
    play()
  })
}
