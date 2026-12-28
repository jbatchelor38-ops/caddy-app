/// <reference lib="webworker" />
import { RecognizerWorker } from '@lichess-org/vosk-browser/dist/vosk.worker.js'
import type { VoskModule, VoskRecognizer } from '@lichess-org/vosk-browser/dist/vosk.worker.js'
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
let buf = 0
let bufSize = 0

const words = (json: string, key: 'text' | 'partial') =>
  ((JSON.parse(json) as Record<string, string>)[key] ?? '').replace(/\[unk\]/g, ' ').replace(/\s+/g, ' ').trim()

function drop() {
  rec?.delete()
  rec = undefined
  parts = []
  last = ''
}

function work(m: ToEngine) {
  const mod = vosk!.module
  if (m.do === 'start') {
    drop()
    task = m.task
    rec = new mod.Recognizer(vosk!.model, m.rate, JSON.stringify(m.phrases))
  } else if (m.do === 'sound') {
    if (!rec || m.task !== task) return
    if (bufSize < m.samples.length) {
      if (buf) mod._free(buf)
      bufSize = m.samples.length
      buf = mod._malloc(bufSize * 4)
    }
    // The engine wants 16-bit loudness, not -1 to 1.
    const s = m.samples
    for (let i = 0; i < s.length; i++) s[i] *= 32768
    mod.HEAPF32.set(s, buf / 4)
    let now = ''
    if (rec.AcceptWaveform(buf, s.length)) {
      const t = words(rec.Result(), 'text')
      if (t) parts.push(t)
    } else now = words(rec.PartialResult(), 'partial')
    const text = [...parts, now].filter(Boolean).join(' ')
    if (text !== last) {
      last = text
      say({ is: 'words', task, text })
    }
  } else if (m.do === 'finish') {
    if (!rec || m.task !== task) return
    const t = words(rec.FinalResult(), 'text')
    if (t) parts.push(t)
    const text = parts.join(' ')
    drop()
    say({ is: 'final', task: m.task, text })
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
