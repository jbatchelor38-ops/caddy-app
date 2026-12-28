import { voiceLog } from './log'
import { engineUrl, PACK_CACHE, packLost, packUrl, removePack } from './pack'

export type ToEngine =
  | { do: 'load'; cache: string; packUrl: string; engineUrl: string }
  | { do: 'start'; task: number; rate: number; phrases: string[]; nearest: boolean }
  | { do: 'sound'; task: number; samples: Float32Array }
  | { do: 'finish'; task: number }
  | { do: 'drop'; task: number }
export type FromEngine =
  | { is: 'ready' }
  | { is: 'words'; task: number; text: string }
  | { is: 'final'; task: number; text: string; /** Someone else was talking, and was left out. */ others: boolean }
  | { is: 'broken'; why: string }

export interface EngineTask {
  sound(samples: Float32Array): void
  /** Everything has been said: hands back the final words. */
  finish(): void
  drop(): void
}
export interface OnEngine {
  words: (text: string) => void
  final: (text: string) => void
  broken: (why: string) => void
}
/** Turns sound into words. Another engine (a phone's own, in a store app) can take this one's place. */
export interface SpeechEngine {
  /** Gets ready ahead of time. */
  warm(): void
  ready(): boolean
  /** `nearest`: leave out people talking farther away. */
  task(o: { rate: number; phrases: string[]; nearest: boolean }, on: OnEngine): EngineTask
  /** Gives the memory back. */
  rest(): void
}

let worker: Worker | undefined
let port: MessagePort | undefined
let loaded = false
let began = 0
let count = 0
let failedStarts = 0
let open: { id: number; on: OnEngine } | undefined
const post = (m: ToEngine, move: Transferable[] = []) => port?.postMessage(m, move)

function quit(why: string) {
  if (!worker) return
  worker.terminate()
  port?.close()
  worker = port = undefined
  loaded = false
  voiceLog('engine-unload', why)
}
function broken(why: string) {
  voiceLog('engine-error', why)
  // Twice in a row it couldn't even start: the download may be damaged, so offer it fresh.
  failedStarts = loaded ? 0 : failedStarts + 1
  quit('broken')
  if (why === 'pack-missing') packLost()
  else if (failedStarts >= 2) {
    failedStarts = 0
    void removePack()
  }
  const t = open
  open = undefined
  t?.on.broken(why)
}

function warm() {
  if (worker) return
  began = performance.now()
  voiceLog('engine-load')
  worker = new Worker(new URL('./vosk.worker.ts', import.meta.url), { type: 'module' })
  worker.onerror = (e) => broken(`worker ${e.message ?? ''}`.trim())
  const ch = new MessageChannel()
  port = ch.port1
  port.onmessage = (e: MessageEvent<FromEngine>) => {
    const m = e.data
    if (m.is === 'ready') {
      loaded = true
      failedStarts = 0
      voiceLog('engine-ready', `${Math.round(performance.now() - began)} ms`)
    } else if (m.is === 'broken') broken(m.why)
    else if (open?.id === m.task) {
      if (m.is === 'words') open.on.words(m.text)
      else {
        const t = open
        open = undefined
        if (m.others) voiceLog('others-left-out')
        t.on.final(m.text)
      }
    }
  }
  worker.postMessage({ port: ch.port2 }, [ch.port2])
  post({ do: 'load', cache: PACK_CACHE, packUrl: packUrl(), engineUrl: engineUrl() })
}

export const vosk: SpeechEngine = {
  warm,
  ready: () => loaded,
  task({ rate, phrases, nearest }, on) {
    warm()
    const id = ++count
    open = { id, on }
    post({ do: 'start', task: id, rate, phrases, nearest })
    return {
      sound: (samples) => post({ do: 'sound', task: id, samples }, [samples.buffer]),
      finish: () => post({ do: 'finish', task: id }),
      drop: () => {
        if (open?.id === id) open = undefined
        post({ do: 'drop', task: id })
      },
    }
  },
  rest: () => {
    if (!open) quit('resting')
  },
}
