import { dropSound } from '../natural/natural'
import { voiceLog } from './log'

/**
 * The microphone itself: opens it, hands over the sound and how loud it is,
 * and always lets go of it. Used only by voice.ts, so two features can never
 * hold it at once.
 */
export type MicProblem = 'denied' | 'no-mic' | 'busy' | 'no-sound' | 'interrupted'

export interface Mic {
  rate: number
  stream: MediaStream
  /** Lets go of the microphone, right away. Safe to call twice. */
  close(): void
}

interface OnMic {
  sound: (samples: Float32Array, level: number) => void
  problem: (why: MicProblem, detail: string) => void
}

/** Long enough to answer the phone's permission question. */
const OPEN_MS = 30_000
/**
 * An iPhone can turn the microphone on and still never hand over any sound:
 * the audio clock stands still. Another try with a different sample rate can
 * get it going when the usual one is stuck, so there are three, each a little
 * more patient, and the last also opens the microphone afresh.
 */
const RATES = [undefined, 44_100, 16_000]
/** For a phone whose usual rate is already one of those. */
const OTHER = 48_000
let usual = 0
const TRY_MS = [1800, 2000, 2500]
/** Sound arrives, but it's only zeros: a headset waking up, or a microphone that hears no one. */
const DEAF_MS = 3000
/** It was listening, and the sound stopped coming. */
const STALL_MS = 2500
const TICK_MS = 100
/** The one that worked last, so a stuck phone isn't waited for again. */
let first = 0

export const canUseMic = () =>
  typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) &&
  typeof AudioContext !== 'undefined' && typeof AudioWorkletNode !== 'undefined'

type AudioSessionish = { type: string }
/** iPhones route sound by what the page says it's doing. */
function session(type: 'play-and-record' | 'auto') {
  const s = (navigator as unknown as { audioSession?: AudioSessionish }).audioSession
  try {
    if (s && s.type !== type) s.type = type
  } catch {
    // Not allowed here: the phone works it out by itself.
  }
}

const nameOf = (e: unknown) => (e as { name?: string } | undefined)?.name ?? 'Error'
function problemFrom(e: unknown): MicProblem {
  const n = nameOf(e)
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'denied'
  if (n === 'NotReadableError' || n === 'AbortError' || n === 'InvalidStateError') return 'busy'
  return 'no-mic'
}

/** How loud a piece of sound is, roughly the way it sounds: 1 is a loud voice close by, and it can go a little over. */
export function loudness(s: Float32Array): number {
  let sum = 0
  for (let i = 0; i < s.length; i++) sum += s[i] * s[i]
  const db = 20 * Math.log10(Math.sqrt(sum / Math.max(1, s.length)) + 1e-9)
  return Math.max(0, (db + 60) / 45)
}

/**
 * Call it straight from the tap, so the phone allows sound. A fresh audio
 * context each time: one that a call or the lock screen interrupted may never
 * run again. `opened` comes with the first real sound, never before. Returns a
 * way to call it off before that.
 */
export function openMic(on: OnMic, opened: (mic: Mic) => void): { close(): void } {
  let over = false
  let stream: MediaStream | undefined
  let ctx: AudioContext | undefined
  let node: AudioWorkletNode | undefined
  let tries = 0
  /** Which try is going: anything left over from an earlier one is ignored. */
  let turn = 0
  let hears = false
  /** Milliseconds without any sound, without anything but zeros, and muted. */
  let still = 0
  let zeros = 0
  let muted = 0
  /** Back from being muted, and not yet heard again. */
  let deaf = false
  const began = performance.now()
  const since = () => `${Math.round(performance.now() - began)} ms`

  const stopTracks = (s?: MediaStream) => s?.getTracks().forEach((t) => {
    t.onmute = t.onunmute = t.onended = null
    t.stop()
  })
  const dropContext = () => {
    if (node) node.port.onmessage = null
    node?.disconnect()
    node = undefined
    if (ctx) {
      ctx.onstatechange = null
      void ctx.close().catch(() => undefined)
    }
    ctx = undefined
  }
  const close = () => {
    if (over) return
    over = true
    clearInterval(tick)
    dropContext()
    stopTracks(stream)
    session('auto')
    voiceLog('mic-closed')
  }
  const fail = (why: MicProblem, detail: string) => {
    if (over) return
    voiceLog('mic-error', `${why} ${detail}`)
    // Nothing worked: start from the usual one next time.
    if (why === 'no-sound') first = 0
    close()
    on.problem(why, detail)
  }
  /** Nothing heard yet: another try, or that's it. */
  const again = (why: string) => {
    if (over) return
    const track = stream?.getAudioTracks()[0]
    voiceLog('no-samples', `${why}, context ${ctx?.state}, clock ${ctx?.currentTime.toFixed(2)}, track ${track?.readyState}${track?.muted ? ' muted' : ''}`)
    if (++tries >= RATES.length) return fail('no-sound', why)
    voiceLog('mic-again', `${tries + 1} of ${RATES.length}`)
    dropContext()
    // A stuck speaker can keep the microphone stuck too.
    dropSound()
    if (tries === RATES.length - 1 || track?.readyState !== 'live') {
      stopTracks(stream)
      stream = undefined
    }
    void start()
  }

  // Counts its own ticks, not the clock: a busy moment on the phone holds up
  // the sound and the ticks alike, and isn't silence.
  const tick = setInterval(() => {
    still += TICK_MS
    if (!stream) {
      if (still >= OPEN_MS) fail('busy', 'no answer')
      return
    }
    zeros += TICK_MS
    if (!hears) {
      if (still >= TRY_MS[tries]) again('no sound')
      else if (zeros >= DEAF_MS) again('only zeros')
      return
    }
    if (stream.getAudioTracks()[0]?.muted) {
      muted += TICK_MS
      // A call or Siri mutes the track first. It rarely comes back in a useful time.
      if (muted >= 1000) fail('interrupted', 'muted')
      return
    }
    muted = 0
    if (deaf && zeros >= DEAF_MS) fail('no-sound', 'nothing after unmute')
    else if (still >= STALL_MS) fail('interrupted', `sound stopped, context ${ctx?.state}`)
  }, TICK_MS)

  const start = async () => {
    const mine = ++turn
    const gone = () => over || mine !== turn
    const which = (first + tries) % RATES.length
    still = zeros = 0
    session('play-and-record')
    try {
      const rate = RATES[which] === usual ? OTHER : RATES[which]
      const c = ctx = rate ? new AudioContext({ sampleRate: rate }) : new AudioContext()
      if (!rate) usual = c.sampleRate
      // Still inside the tap. The promise can hang until the microphone is on, so nothing waits for it.
      void c.resume().catch(() => undefined)
      // The state right after opening is often a passing one, so until something's heard only the sound itself counts.
      c.onstatechange = () => {
        const st = c.state as string
        voiceLog('context', st)
        if (st === 'interrupted' && hears) fail('interrupted', 'context')
      }
      const [got] = await Promise.all([
        stream ?? navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, autoGainControl: true } }).then((s) => {
          // Called off while the phone was still asking.
          if (gone()) {
            stopTracks(s)
            return s
          }
          stream = s
          still = zeros = 0
          voiceLog('mic-granted', since())
          return s
        }),
        c.audioWorklet.addModule(`${import.meta.env.BASE_URL}voice/mic-worklet.js`),
      ])
      if (gone()) return
      const track = got.getAudioTracks()[0]
      if (!track) return fail('no-mic', 'no track')
      voiceLog('mic-open', `${c.sampleRate} Hz, ${track.readyState}${track.muted ? ', muted' : ''}, ${since()}`)
      track.onended = () => (hears ? fail('interrupted', 'track ended') : again('track ended'))
      track.onmute = () => voiceLog('mic-muted')
      track.onunmute = () => {
        voiceLog('mic-unmuted')
        deaf = hears
        zeros = 0
      }
      node = new AudioWorkletNode(c, 'mic-tap')
      node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        if (gone()) return
        const samples = e.data
        still = 0
        // Nothing but zeros is a microphone that is open but deaf. Once it has
        // heard anything, zeros can just be a quiet moment.
        if (!hears || deaf) {
          if (!samples.some((x) => x !== 0)) return
          deaf = false
          if (!hears) {
            hears = true
            first = which
            opened({ rate: c.sampleRate, stream: got, close })
            if (over) return
          }
        }
        on.sound(samples, loudness(samples))
      }
      // Its output is silence, but a phone may only run what leads to the speaker.
      c.createMediaStreamSource(got).connect(node).connect(c.destination)
      if (c.state !== 'running') void c.resume().catch(() => undefined)
    } catch (e) {
      if (gone()) return
      const n = nameOf(e)
      // With the microphone already on, it's the sound side that failed. The first
      // error can be the phone still switching over from talking.
      if (stream || n === 'InvalidStateError' || n === 'AbortError') {
        if (tries < RATES.length - 1) return again(n)
      }
      fail(problemFrom(e), n)
    }
  }
  void start()
  return { close }
}
