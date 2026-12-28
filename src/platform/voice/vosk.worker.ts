/// <reference lib="webworker" />
import { RecognizerWorker } from '@lichess-org/vosk-browser/dist/vosk.worker.js'
import type { VoskModule, VoskRecognizer } from '@lichess-org/vosk-browser/dist/vosk.worker.js'
import { nearest } from './nearest'
import type { FromEngine, ToEngine } from './engine'
import { untar } from './untar'

/**
 * Runs the Vosk speech engine off the main thread, so the map and the buttons
 * stay quick. Everything it needs comes from the cache on the phone.
 */

// The library listens to the worker's own messages, so ours use a separate channel.
let port: MessagePort
const say = (m: FromEngine) => port.postMessage(m)

let vosk: RecognizerWorker | undefined
let queue: ToEngine[] = []
let ready = false

/** Loads the model straight into memory. The library would keep a second, unpacked copy in storage. */
async function load(m: Extract<ToEngine, { do: 'load' }>) {
  const cache = await caches.open(m.cache)
  const pack = await cache.match(m.packUrl)
  if (!pack?.body) throw new Error('pack-missing')
  let engine = await cache.match(m.engineUrl)
  if (!engine) {
    // The app was updated since the pack was saved.
    engine = await fetch(m.engineUrl)
    if (!engine.ok) throw new Error('engine-missing')
    await cache.put(m.engineUrl, engine.clone()).catch(() => undefined)
  }
  const wasm = URL.createObjectURL(new Blob([await engine.arrayBuffer()], { type: 'application/wasm' }))
  const w = new RecognizerWorker()
  // Its own log would repeat the phrase list.
  w.logger.setLogLevel(-1)
  const files: string[] = []
  let mod: VoskModule
  Object.defineProperty(w, 'module', {
    get: () => mod,
    set: (v: VoskModule) => {
      mod = v
      v.syncFilesystem = () => Promise.resolve()
      v.downloadAndExtract = async (_url, path) => {
        const tar = new Uint8Array(await new Response(pack.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
        for (const f of untar(tar)) {
          const full = `${path}/${f.name}`
          v.FS.mkdirTree(full.slice(0, full.lastIndexOf('/')))
          v.FS.writeFile(full, f.data)
          files.push(full)
        }
      }
    },
  })
  await w.load('pack', wasm)
  URL.revokeObjectURL(wasm)
  // The engine has read them: give the memory back.
  for (const f of files) {
    try {
      mod!.FS.unlink(f)
    } catch {
      // Still in use by the engine.
    }
  }
  vosk = w
}

let rec: VoskRecognizer | undefined
let task = 0
let parts: string[] = []
let last = ''
/** What was heard, to go over once more if someone else was talking too. */
let kept: Float32Array[] | undefined
let rate = 0
let phrases = ''
interface Timed { word: string; start: number; end: number }
let timed: Timed[] = []
let buf = 0
let bufSize = 0

const words = (json: string, key: 'text' | 'partial') =>
  ((JSON.parse(json) as Record<string, string>)[key] ?? '').replace(/\[unk\]/g, ' ').replace(/\s+/g, ' ').trim()

function drop() {
  rec?.delete()
  rec = undefined
  parts = []
  last = ''
  kept = undefined
  timed = []
}

/** Gives sound to the engine. True at the end of a sentence. */
function feed(r: VoskRecognizer, s: Float32Array): boolean {
  const mod = vosk!.module
  if (bufSize < s.length) {
    if (buf) mod._free(buf)
    bufSize = s.length
    buf = mod._malloc(bufSize * 4)
  }
  // The engine wants 16-bit loudness, not -1 to 1.
  const heap = mod.HEAPF32
  for (let i = 0; i < s.length; i++) heap[buf / 4 + i] = s[i] * 32768
  return r.AcceptWaveform(buf, s.length)
}
const timesIn = (json: string) => (JSON.parse(json) as { result?: Timed[] }).result ?? []

/**
 * The words again with only the closest voice, when some of the words came
 * from someone farther away. Wind and other noise without words change nothing.
 */
function onlyYou(): string | undefined {
  if (!kept?.length) return undefined
  const all = new Float32Array(kept.reduce((n, s) => n + s.length, 0))
  let at = 0
  for (const s of kept) {
    all.set(s, at)
    at += s.length
  }
  const near = nearest(all, rate)
  if (!near) return undefined
  const yours = (w: Timed) => near.you.some(([a, b]) => (w.start + w.end) / 2 > a - 0.1 && (w.start + w.end) / 2 < b + 0.1)
  const real = timed.filter((w) => w.word !== '[unk]')
  if (real.every(yours) || !real.some(yours)) return undefined
  const again = new (vosk!.module.Recognizer)(vosk!.model, rate, phrases)
  try {
    const said: string[] = []
    for (let i = 0; i < near.sound.length; i += 4096) if (feed(again, near.sound.subarray(i, i + 4096))) said.push(words(again.Result(), 'text'))
    said.push(words(again.FinalResult(), 'text'))
    return said.filter(Boolean).join(' ') || undefined
  } finally {
    again.delete()
  }
}

function work(m: ToEngine) {
  const mod = vosk!.module
  if (m.do === 'start') {
    drop()
    task = m.task
    rate = m.rate
    phrases = JSON.stringify(m.phrases)
    rec = new mod.Recognizer(vosk!.model, rate, phrases)
    if (m.nearest) {
      kept = []
      rec.SetWords(true)
    }
  } else if (m.do === 'sound') {
    if (!rec || m.task !== task) return
    kept?.push(m.samples)
    let now = ''
    if (feed(rec, m.samples)) {
      const json = rec.Result()
      if (kept) timed.push(...timesIn(json))
      const t = words(json, 'text')
      if (t) parts.push(t)
    } else now = words(rec.PartialResult(), 'partial')
    const text = [...parts, now].filter(Boolean).join(' ')
    if (text !== last) {
      last = text
      say({ is: 'words', task, text })
    }
  } else if (m.do === 'finish') {
    if (!rec || m.task !== task) return
    const json = rec.FinalResult()
    if (kept) timed.push(...timesIn(json))
    const t = words(json, 'text')
    if (t) parts.push(t)
    const you = onlyYou()
    const text = you ?? parts.join(' ')
    drop()
    say({ is: 'final', task: m.task, text, others: you !== undefined })
  } else if (m.do === 'drop' && m.task === task) drop()
}

const handle = (m: ToEngine) => {
  if (m.do === 'load') {
    load(m).then(() => {
      ready = true
      say({ is: 'ready' })
      const waiting = queue
      queue = []
      waiting.forEach(guarded)
    }).catch((e: unknown) => say({ is: 'broken', why: e instanceof Error ? e.message : String(e) }))
  } else if (ready) guarded(m)
  // Said while the engine was still loading: kept, so the first words aren't lost.
  else queue.push(m)
}
const guarded = (m: ToEngine) => {
  try {
    work(m)
  } catch (e) {
    say({ is: 'broken', why: e instanceof Error ? e.message : String(e) })
  }
}

self.addEventListener('message', (e: MessageEvent<{ port?: MessagePort }>) => {
  if (!e.data?.port) return
  port = e.data.port
  port.onmessage = (x: MessageEvent<ToEngine>) => handle(x.data)
})
