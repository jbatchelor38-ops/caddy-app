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

/** A microphone that is on but hands over nothing but zeros isn't hearing anyone. */
const NO_SOUND_MS = 3000
/** Long enough to answer the phone's permission question. */
const OPEN_MS = 30_000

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
 * run again. Returns a way to call it off before it has opened.
 */
export function openMic(on: OnMic, opened: (mic: Mic) => void): { close(): void } {
  let over = false
  let stream: MediaStream | undefined
  let ctx: AudioContext | undefined
  let node: AudioWorkletNode | undefined
  /** Back from being muted, and not yet heard again. */
  let deaf = false
  let watch: ReturnType<typeof setTimeout> | undefined
  const stopTracks = (s?: MediaStream) => s?.getTracks().forEach((t) => {
    t.onmute = t.onunmute = t.onended = null
    t.stop()
  })
  const close = () => {
    if (over) return
    over = true
    clearTimeout(watch)
    if (node) node.port.onmessage = null
    node?.disconnect()
    stopTracks(stream)
    if (ctx) {
      ctx.onstatechange = null
      void ctx.close().catch(() => undefined)
    }
    session('auto')
    voiceLog('mic-closed')
  }
  const fail = (why: MicProblem, detail: string) => {
    if (over) return
    voiceLog('mic-error', `${why} ${detail}`)
    close()
    on.problem(why, detail)
  }

  const start = async () => {
    session('play-and-record')
    try {
      ctx = new AudioContext()
      // Still inside the tap. The promise can hang until the microphone is on, so nothing waits for it.
      void ctx.resume().catch(() => undefined)
      watch = setTimeout(() => fail('busy', 'no answer'), OPEN_MS)
      const [got] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, autoGainControl: true } }).then((s) => {
          // Called off while the phone was still asking.
          if (over) stopTracks(s)
          else stream = s
          return s
        }),
        ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}voice/mic-worklet.js`),
      ])
      if (over) return
      clearTimeout(watch)
      const track = got.getAudioTracks()[0]
      if (!track) return fail('no-mic', 'no track')
      voiceLog('mic-open', `${ctx.sampleRate} Hz, ${track.readyState}${track.muted ? ', muted' : ''}`)
      track.onended = () => fail('interrupted', 'track ended')
      // A call or Siri mutes the track first. It rarely comes back in a useful time.
      track.onmute = () => {
        voiceLog('mic-muted')
        clearTimeout(watch)
        watch = setTimeout(() => fail('interrupted', 'muted'), 1000)
      }
      track.onunmute = () => {
        voiceLog('mic-unmuted')
        deaf = true
        clearTimeout(watch)
        watch = setTimeout(() => fail('no-sound', 'nothing after unmute'), NO_SOUND_MS)
      }
      ctx.onstatechange = () => {
        const st = ctx?.state as string
        voiceLog('context', st)
        if (st === 'interrupted') fail('interrupted', 'context')
      }
      node = new AudioWorkletNode(ctx, 'mic-tap')
      let hears = false
      node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        if (over) return
        const samples = e.data
        // Nothing but zeros is a microphone that is open but deaf. Once it has
        // heard anything, zeros can just be a quiet moment.
        if (!hears || deaf) {
          if (!samples.some((x) => x !== 0)) return
          hears = true
          deaf = false
          clearTimeout(watch)
        }
        on.sound(samples, loudness(samples))
      }
      // Its output is silence, but a phone may only run what leads to the speaker.
      ctx.createMediaStreamSource(got).connect(node).connect(ctx.destination)
      if (ctx.state !== 'running') void ctx.resume().catch(() => undefined)
      watch = setTimeout(() => {
        voiceLog('no-samples', `context ${ctx?.state}, track ${track.readyState}${track.muted ? ' muted' : ''}`)
        fail('no-sound', 'no samples')
      }, NO_SOUND_MS)
      opened({ rate: ctx.sampleRate, stream: got, close })
    } catch (e) {
      fail(problemFrom(e), nameOf(e))
    }
  }
  void start()
  return { close }
}
