import * as ort from 'onnxruntime-web/wasm'

/**
 * Turns words into sound, off the main thread. Follows Supertone's own web
 * example for Supertonic 3: how long it takes to say, what it should sound
 * like, a few passes that shape it, then the sound itself.
 */
export type ToNatural =
  | { do: 'load'; cache: string; files: Record<'duration' | 'text' | 'sound' | 'wave' | 'voices' | 'engine', string> }
  | { do: 'say'; job: number; pieces: string[]; voice: number; speed: number }
  | { do: 'stop' }
export type FromNatural =
  | { is: 'ready' }
  | { is: 'piece'; job: number; index: number; sound: Float32Array<ArrayBuffer>; /** Working time over speaking time. */ pace: number }
  | { is: 'broken'; why: string }

export const NATURAL_RATE = 44100
/** One step of the shaping passes covers this much sound. */
const CHUNK = 512 * 6
const CHANNELS = 144
/** Fewer passes keep up on a slower phone. Never 3: checked with speech-to-text, a quarter of the words come out wrong. */
const PASSES = 5
const FEWEST = 4
/** What the model knows each character as, counting from 2. */
const LETTERS = ' !"$%&\'()*+,-./0123456789:;<=>?ABCDEFGHIJKLMNOPQRSTUVWXYZ^abcdefghijklmnopqrstuvwxyz{}~'

interface Model {
  duration: ort.InferenceSession
  text: ort.InferenceSession
  sound: ort.InferenceSession
  wave: ort.InferenceSession
  voices: ArrayBuffer
}
const post = (m: FromNatural, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move)
let model: Promise<Model> | undefined
let current = 0
let passes = PASSES
let slow = 0

async function load(m: Extract<ToNatural, { do: 'load' }>): Promise<Model> {
  const c = await caches.open(m.cache)
  const get = async (url: string) => {
    const r = await c.match(url)
    if (!r) throw new Error('pack-missing')
    return r.arrayBuffer()
  }
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmBinary = await get(m.files.engine)
  // One at a time, so only one file's bytes are held twice.
  const open = async (url: string) => ort.InferenceSession.create(new Uint8Array(await get(url)), { executionProviders: ['wasm'] })
  const ready: Model = {
    duration: await open(m.files.duration),
    text: await open(m.files.text),
    sound: await open(m.files.sound),
    wave: await open(m.files.wave),
    voices: await get(m.files.voices),
  }
  // The very first words always take longer, so get them over with where nobody's waiting.
  await sayPiece(ready, 'Ready.', 0, 1, () => false)
  return ready
}

/** Lets a "stop" that has arrived be read. */
const breathe = () => new Promise<void>((r) => { setTimeout(r) })
const f32 = (data: Float32Array, dims: number[]) => new ort.Tensor('float32', data, dims)

/** A voice is two small tables, stored back to back for every voice. */
function voiceOf(voices: ArrayBuffer, which: number) {
  const [n, a, b, , c, d] = [...new BigInt64Array(voices, 0, 6)].map(Number)
  const all = new Float32Array(voices, 48)
  const from = n * a * b + which * c * d
  return { style: f32(all.slice(which * a * b, (which + 1) * a * b), [1, a, b]), timing: f32(all.slice(from, from + c * d), [1, c, d]) }
}

/** Trims the silence it leaves at each end; the pauses are added when it's played. */
function trim(w: Float32Array): Float32Array<ArrayBuffer> {
  let a = 0
  let b = w.length - 1
  while (a < b && Math.abs(w[a]) < 0.01) a++
  while (b > a && Math.abs(w[b]) < 0.01) b--
  return w.slice(Math.max(0, a - 1300), Math.min(w.length, b + 3500))
}

async function sayPiece(m: Model, words: string, which: number, speed: number, stopped: () => boolean) {
  const plain = words.normalize('NFKD').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
  const ids = [...`<en>${/[.!?,]$/.test(plain) ? plain : `${plain}.`}</en>`].map((ch) => LETTERS.indexOf(ch)).filter((i) => i >= 0).map((i) => BigInt(i + 2))
  const { style, timing } = voiceOf(m.voices, which)
  const text_ids = new ort.Tensor('int64', BigInt64Array.from(ids), [1, ids.length])
  const text_mask = f32(new Float32Array(ids.length).fill(1), [1, 1, ids.length])
  const seconds = Number((await m.duration.run({ text_ids, style_dp: timing, text_mask })).duration.data[0]) / speed
  const text_emb = (await m.text.run({ text_ids, style_ttl: style, text_mask })).text_emb
  const long = Math.max(1, Math.ceil((seconds * NATURAL_RATE) / CHUNK))
  let x = new Float32Array(CHANNELS * long)
  for (let i = 0; i < x.length; i++) x[i] = Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) * Math.cos(2 * Math.PI * Math.random())
  const latent_mask = f32(new Float32Array(long).fill(1), [1, 1, long])
  const total_step = f32(new Float32Array([passes]), [1])
  for (let i = 0, n = passes; i < n; i++) {
    await breathe()
    if (stopped()) return undefined
    const out = await m.sound.run({ noisy_latent: f32(x, [1, CHANNELS, long]), text_emb, style_ttl: style, latent_mask, text_mask, current_step: f32(new Float32Array([i]), [1]), total_step })
    x = out.denoised_latent.data as Float32Array<ArrayBuffer>
  }
  const wav = (await m.wave.run({ latent: f32(x, [1, CHANNELS, long]) })).wav_tts.data as Float32Array
  return trim(wav.subarray(0, Math.floor(seconds * NATURAL_RATE)))
}

async function say(m: Extract<ToNatural, { do: 'say' }>) {
  const stopped = () => current !== m.job
  const ready = await model
  if (!ready) throw new Error('not loaded')
  for (const [index, words] of m.pieces.entries()) {
    await breathe()
    if (stopped()) return
    const began = performance.now()
    const sound = await sayPiece(ready, words, m.voice, m.speed, stopped)
    if (!sound || stopped()) return
    const pace = (performance.now() - began) / 1000 / (sound.length / NATURAL_RATE)
    // Slower than talking, twice running: fewer passes from here on, so it doesn't stop between sentences.
    // A word or two always looks slow, so those don't count.
    if (sound.length > NATURAL_RATE) slow = pace > 0.9 ? slow + 1 : 0
    if (slow >= 2) passes = FEWEST
    post({ is: 'piece', job: m.job, index, sound, pace }, [sound.buffer])
  }
}

const broken = (e: unknown) => post({ is: 'broken', why: String((e as Error)?.message ?? e).slice(0, 120) })
let line = Promise.resolve()
self.onmessage = (e: MessageEvent<ToNatural>) => {
  const m = e.data
  if (m.do === 'load') {
    model = load(m)
    model.then(() => post({ is: 'ready' }), broken)
  } else if (m.do === 'stop') current = 0
  else {
    current = m.job
    // One at a time: the last one stops itself first.
    line = line.then(() => say(m)).catch(broken)
  }
}
