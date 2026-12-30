import { useSyncExternalStore } from 'react'
import { voiceLog } from '../voice/log'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

/**
 * The natural voice: a one-time download that lets this phone talk like a
 * person by itself, since iPhones only share their older voices with web
 * apps. Kept in its own cache, like the speech pack, so an app update never
 * downloads it again. Each file is checked and kept as it arrives, so a
 * download that stops partway carries on from there.
 */
export const NATURAL_CACHE = 'caddy-natural-1'
interface PackFile { name: string; url: () => string; bytes: number; sha: string }
const at = (name: string) => () => new URL(`${import.meta.env.BASE_URL}voice/natural/${name}`, location.href).href
export const NATURAL_FILES: PackFile[] = [
  { name: 'duration', url: at('duration_predictor.onnx'), bytes: 3700147, sha: 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db' },
  { name: 'text', url: at('text_encoder.onnx'), bytes: 36416150, sha: 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff' },
  { name: 'sound', url: at('vector_estimator.onnx'), bytes: 78400833, sha: '20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd' },
  { name: 'wave', url: at('vocoder.onnx'), bytes: 25991073, sha: 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152' },
  { name: 'voices', url: at('voices.bin'), bytes: 517168, sha: '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8' },
  { name: 'engine', url: () => new URL(wasmUrl, location.href).href, bytes: 14848852, sha: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d' },
]
const TOTAL = NATURAL_FILES.reduce((n, f) => n + f.bytes, 0)
export const NATURAL_MB = Math.round(TOTAL / 1_000_000)
/** The engine's address changes with the app's version, so it's kept under a name that doesn't. */
export const keptAs = (f: { name: string }) => new URL(`${import.meta.env.BASE_URL}voice/natural/kept/${f.name}`, location.href).href

export type NaturalState = 'checking' | 'none' | 'downloading' | 'ready' | 'failed' | 'full' | 'unsupported'
let state: NaturalState = 'checking'
let progress = 0
let snapshot: { state: NaturalState; progress: number } = { state, progress }
const subs = new Set<() => void>()
const set = (s: NaturalState, p = progress) => {
  if (s !== state) voiceLog('pack', `natural ${s}`)
  state = s
  progress = p
  snapshot = { state, progress }
  subs.forEach((f) => f())
}

const supported = () =>
  typeof caches !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof Worker !== 'undefined' && typeof AudioContext !== 'undefined'

let checked: Promise<void> | undefined
export function checkNatural(): Promise<void> {
  return (checked ??= (async () => {
    if (!supported()) return set('unsupported')
    try {
      const c = await caches.open(NATURAL_CACHE)
      const have = await Promise.all(NATURAL_FILES.map((f) => c.match(keptAs(f))))
      set(have.every(Boolean) ? 'ready' : 'none')
    } catch {
      set('none')
    }
  })())
}
export const naturalState = () => state
export function useNatural() {
  return useSyncExternalStore((f) => {
    subs.add(f)
    void checkNatural()
    return () => subs.delete(f)
  }, () => snapshot)
}

let stopper: AbortController | undefined
export const cancelNatural = () => stopper?.abort()

async function fetchFile(f: PackFile, signal: AbortSignal, moved: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const r = await fetch(f.url(), { signal, cache: 'no-store' })
  if (!r.ok || !r.body) throw new Error(`${f.name} ${r.status}`)
  const all = new Uint8Array(f.bytes)
  let n = 0
  const reader = r.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (n + value.length > f.bytes) throw new Error(`${f.name} too long`)
    all.set(value, n)
    n += value.length
    moved(n)
  }
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map((b) => b.toString(16).padStart(2, '0')).join('')
  if (n !== f.bytes || sha !== f.sha) throw new Error(`${f.name} damaged`)
  return all
}

export async function downloadNatural(): Promise<void> {
  await checkNatural()
  if (state === 'downloading' || state === 'ready' || state === 'unsupported') return
  set('downloading', 0)
  const ac = (stopper = new AbortController())
  try {
    const c = await caches.open(NATURAL_CACHE)
    let before = 0
    for (const f of NATURAL_FILES) {
      if (!(await c.match(keptAs(f)))) {
        const all = await fetchFile(f, ac.signal, (n) => {
          const p = Math.floor(((before + n) / TOTAL) * 100) / 100
          if (p !== progress) set('downloading', p)
        })
        await c.put(keptAs(f), new Response(all))
      }
      before += f.bytes
    }
    void navigator.storage?.persist?.().catch(() => false)
    set('ready', 1)
  } catch (e) {
    voiceLog('pack', `natural error ${(e as Error).name} ${(e as Error).message}`)
    set(ac.signal.aborted ? 'none' : (e as Error).name === 'QuotaExceededError' ? 'full' : 'failed', 0)
  } finally {
    stopper = undefined
  }
}

export async function removeNatural(): Promise<void> {
  await caches.delete(NATURAL_CACHE).catch(() => false)
  set('none', 0)
}
