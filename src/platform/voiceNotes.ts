import { createStore, del, get, set } from 'idb-keyval'
import { markListened } from './listen'

/**
 * Spoken Caddy Log notes: the recording, kept on this phone in its own
 * database (apart from courses, rounds and the bag, so a big recording can
 * never get in the way of loading them), plus what the phone heard, when it
 * can turn speech into words. A Capacitor build can swap in native audio.
 */

let store: ReturnType<typeof createStore> | undefined
const db = () => (store ??= createStore('caddy-voice', 'notes'))
const usable = () => typeof indexedDB !== 'undefined'

export async function saveRecording(id: string, audio: Blob): Promise<void> {
  if (usable()) await set(id, audio, db())
}
export async function loadRecording(id: string): Promise<Blob | undefined> {
  return usable() ? get<Blob>(id, db()) : undefined
}
export async function removeRecording(id: string): Promise<void> {
  if (usable()) await del(id, db()).catch(() => undefined)
}

/** The longest note: plenty for "pulled it, ball was above my feet". */
export const MAX_SECONDS = 30

// Speech-to-words, where the browser has it (Safari and Chrome call it webkitSpeechRecognition).
export interface Recognizer {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onspeechstart?: (() => void) | null
  /** The phone is really capturing sound now. */
  onaudiostart?: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognizerClass = new () => Recognizer
export const recognizerClass = (): RecognizerClass | undefined => {
  const w = globalThis as unknown as { SpeechRecognition?: RecognizerClass; webkitSpeechRecognition?: RecognizerClass }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

/** iPads say they're Macs, but no Mac has a touch screen. */
export const isIPhone = () =>
  typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent ?? '') || (/Macintosh/.test(navigator.userAgent ?? '') && navigator.maxTouchPoints > 1))

export const canRecord = () =>
  typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined'
export const canTranscribe = () => Boolean(recognizerClass())

export interface Recording {
  /** Stops and hands back the recording (if there is one) and the words heard. */
  stop(): Promise<{ audio?: Blob; text: string }>
  /** Throws it away. */
  cancel(): void
}

/**
 * Starts listening: records the audio and, where the phone can, writes down
 * the words as you speak (`onWords` gets the text so far). Either half can
 * fail on its own; the note is still made from whatever worked.
 */
export async function startRecording(onWords: (text: string) => void, onTrouble: (why: string) => void): Promise<Recording> {
  let stream: MediaStream | undefined
  let recorder: MediaRecorder | undefined
  const chunks: Blob[] = []
  if (canRecord()) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t))
      recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      recorder.start()
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop())
      stream = undefined
      recorder = undefined
      const denied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')
      onTrouble(denied ? 'mic-denied' : 'no-mic')
    }
  }

  let finalText = ''
  let interim = ''
  let rec: Recognizer | undefined
  let ended: (() => void) | undefined
  const Rec = recognizerClass()
  if (Rec) {
    try {
      rec = new Rec()
      rec.lang = navigator.language || 'en-US'
      rec.continuous = true
      rec.interimResults = true
      rec.onresult = (e) => {
        interim = ''
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i]
          if (r.isFinal) finalText += `${finalText ? ' ' : ''}${r[0].transcript.trim()}`
          else interim += r[0].transcript
        }
        onWords(`${finalText}${interim ? ` ${interim.trim()}` : ''}`.trim())
      }
      rec.onerror = (e) => {
        if (e.error !== 'no-speech' && e.error !== 'aborted') onTrouble(`words-${e.error}`)
      }
      rec.onend = () => {
        markListened()
        ended?.()
      }
      rec.start()
      markListened()
    } catch {
      rec = undefined
    }
  }
  if (!recorder && !rec) throw new Error('no-voice')

  const release = () => stream?.getTracks().forEach((t) => t.stop())
  return {
    async stop() {
      const words = new Promise<void>((res) => {
        if (!rec) return res()
        ended = res
        // Some phones never say they've finished: don't wait forever.
        setTimeout(res, 1500)
        try {
          rec.stop()
        } catch {
          res()
        }
      })
      const audio = new Promise<Blob | undefined>((res) => {
        if (!recorder || recorder.state === 'inactive') return res(undefined)
        recorder.onstop = () => res(chunks.length ? new Blob(chunks, { type: recorder!.mimeType || chunks[0].type }) : undefined)
        recorder.stop()
      })
      const [blob] = await Promise.all([audio, words])
      release()
      return { audio: blob, text: `${finalText}${interim ? ` ${interim.trim()}` : ''}`.trim() }
    },
    cancel() {
      try {
        // Never abort(): on iPhone it can leave the next session deaf (see listen.ts).
        if (rec) rec.onresult = rec.onerror = null
        rec?.stop()
        if (rec) markListened()
      } catch {
        // already stopped
      }
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      release()
    },
  }
}
