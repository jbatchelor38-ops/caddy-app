import { useSyncExternalStore } from 'react'
import { voiceLog } from './log'
import wasmUrl from '@lichess-org/vosk-browser/dist/vosk.wasm?url'

/**
 * The speech pack: a one-time download that lets this phone turn speech into
 * words by itself. It lives in its own cache, apart from the app's files (so
 * an update never downloads it again) and from your rounds.
 */
export const PACK_CACHE = 'caddy-speech-1'
export const PACK_BYTES = 28301555
export const PACK_MB = Math.round((PACK_BYTES + 2_992_690) / 1_000_000)
const PACK_SHA = 'b09a0435e100822f68af5ed5661731e7706400012ce57d125badbaa73db4480b'
export const packUrl = () => new URL(`${import.meta.env.BASE_URL}voice/en-us-1.bin`, location.href).href
export const engineUrl = () => new URL(wasmUrl, location.href).href

export type PackState = 'checking' | 'none' | 'downloading' | 'ready' | 'failed' | 'unsupported'
let state: PackState = 'checking'
let progress = 0
let snapshot: { state: PackState; progress: number } = { state, progress }
const subs = new Set<() => void>()
const set = (s: PackState, p = progress) => {
  if (s !== state) voiceLog('pack', s)
  state = s
  progress = p
  snapshot = { state, progress }
  subs.forEach((f) => f())
}

const supported = () =>
  typeof caches !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof DecompressionStream !== 'undefined' &&
  typeof Worker !== 'undefined' && typeof AudioWorkletNode !== 'undefined' && Boolean(globalThis.navigator?.mediaDevices?.getUserMedia)

let checked: Promise<void> | undefined
export function checkPack(): Promise<void> {
  return (checked ??= (async () => {
    if (!supported()) return set('unsupported')
    try {
      const c = await caches.open(PACK_CACHE)
      set((await c.match(packUrl())) ? 'ready' : 'none')
    } catch {
      set('none')
    }
  })())
}

export const packState = () => state

export function usePack(): { state: PackState; progress: number } {
  return useSyncExternalStore((f) => {
    subs.add(f)
    void checkPack()
    return () => subs.delete(f)
  }, () => snapshot)
}

let stopper: AbortController | undefined
export const cancelPack = () => stopper?.abort()

/** Downloads the pack, checks it arrived whole, and only then keeps it. */
export async function downloadPack(): Promise<void> {
  await checkPack()
  if (state === 'downloading' || state === 'ready' || state === 'unsupported') return
  set('downloading', 0)
  const ac = (stopper = new AbortController())
  try {
    const engine = await fetch(engineUrl(), { signal: ac.signal })
    if (!engine.ok) throw new Error(`engine ${engine.status}`)
    const engineBytes = await engine.arrayBuffer()
    const r = await fetch(packUrl(), { signal: ac.signal, cache: 'no-store' })
    if (!r.ok || !r.body) throw new Error(`pack ${r.status}`)
    const all = new Uint8Array(PACK_BYTES)
    let n = 0
    const reader = r.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (n + value.length > PACK_BYTES) throw new Error('too long')
      all.set(value, n)
      n += value.length
      const p = Math.floor((n / PACK_BYTES) * 100) / 100
      if (p !== progress) set('downloading', p)
    }
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map((b) => b.toString(16).padStart(2, '0')).join('')
    if (n !== PACK_BYTES || sha !== PACK_SHA) throw new Error('damaged')
    const c = await caches.open(PACK_CACHE)
    await c.put(engineUrl(), new Response(engineBytes, { headers: { 'Content-Type': 'application/wasm' } }))
    await c.put(packUrl(), new Response(all, { headers: { 'Content-Type': 'application/octet-stream' } }))
    void navigator.storage?.persist?.().catch(() => false)
    set('ready', 1)
  } catch (e) {
    voiceLog('pack', `error ${(e as Error).message}`)
    set(ac.signal.aborted ? 'none' : 'failed', 0)
  } finally {
    stopper = undefined
  }
}

export async function removePack(): Promise<void> {
  await caches.delete(PACK_CACHE).catch(() => false)
  set('none', 0)
}

/** The phone cleared it, or it won't open: offer it again. */
export const packLost = () => set('none', 0)
