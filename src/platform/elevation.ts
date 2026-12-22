import type { LngLat } from '../domain/types'
import { createStorage } from './storage'

/**
 * Ground height from the USGS Elevation Point Query Service (free, public
 * domain, US only, 1 m lidar where it exists, which covers coastal NC).
 *
 * Heights are cached on the phone under their own key, kept out of the app
 * data and out of backups, so the course's greens and tees only need looking
 * up once and still work with a weak signal later.
 */
export const ELEVATION_HOST = 'https://epqs.nationalmap.gov'
const CACHE_KEY = 'elevationCache'
const MAX_ENTRIES = 3000

export function elevationUrl(p: LngLat): string {
  const q = new URLSearchParams({ x: String(p[0]), y: String(p[1]), units: 'Feet', wkid: '4326', includeDate: 'false' })
  return `${ELEVATION_HOST}/v1/json?${q}`
}

/** EPQS answers `{ value: "12.3" }` (sometimes a number), or -1000000 with no data. */
export function parseElevation(json: unknown): number | undefined {
  const v = (json as { value?: unknown } | null)?.value
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  if (!Number.isFinite(n) || n < -1000 || n > 30000) return undefined
  return n
}

/**
 * Cache key: rounded to 5 decimals (about 1 m) for fixed spots like greens,
 * or 4 (about 10 m) for where you're standing, so walking around doesn't
 * fire a lookup every step.
 */
export function elevationKey(p: LngLat, decimals: 4 | 5 = 5): string {
  return `${p[0].toFixed(decimals)},${p[1].toFixed(decimals)}`
}

type Listener = () => void

/** Give up waiting for the saved cache after this (iPhone storage can hang on open). */
const LOAD_TIMEOUT_MS = 3000
/** After a failed lookup, wait this long before trying that spot again. */
const RETRY_AFTER_MS = 5 * 60 * 1000

export class ElevationCache {
  /** Fixed spots (tees, greens, targets): saved on the phone. */
  private map = new Map<string, number>()
  /** Where you've stood: kept in memory for this visit only, never saved. */
  private temp = new Map<string, number>()
  private failedAt = new Map<string, number>()
  private pending = new Map<string, Promise<number | undefined>>()
  private listeners = new Set<Listener>()
  private loaded: Promise<void>
  private storage = createStorage()

  private fetcher: (p: LngLat) => Promise<number | undefined>

  constructor(fetcher: (p: LngLat) => Promise<number | undefined> = fetchElevation) {
    this.fetcher = fetcher
    const saved = this.storage.get<Record<string, number>>(CACHE_KEY)
    const timeout = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), LOAD_TIMEOUT_MS))
    this.loaded = Promise.race([saved, timeout])
      .then((saved) => {
        if (saved && typeof saved === 'object') {
          for (const [k, v] of Object.entries(saved)) if (typeof v === 'number' && Number.isFinite(v)) this.map.set(k, v)
          this.emit()
        }
      })
      .catch(() => undefined)
  }

  /** Done once the heights saved on the phone are read. */
  ready(): Promise<void> {
    return this.loaded
  }

  /** The signal is back: spots that failed without it can be asked for again. */
  forgetFailures() {
    this.failedAt.clear()
    this.emit()
  }

  peek(key: string): number | undefined {
    return this.map.get(key) ?? this.temp.get(key)
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l)
    return () => {
      this.listeners.delete(l)
    }
  }

  /**
   * Looks a spot up (once at a time per spot). Only the rounded spot is
   * sent, the same rounding as the cache key, so your own position goes out
   * to about 10 m. Failures aren't cached; that spot is retried later.
   */
  async get(p: LngLat, decimals: 4 | 5 = 5): Promise<number | undefined> {
    await this.loaded
    const key = elevationKey(p, decimals)
    const store = decimals === 5 ? this.map : this.temp
    const have = store.get(key)
    if (have !== undefined) {
      // Most recently used goes to the back, so your home course stays.
      store.delete(key)
      store.set(key, have)
      return have
    }
    const inFlight = this.pending.get(key)
    if (inFlight) return inFlight
    const failed = this.failedAt.get(key)
    if (failed && Date.now() - failed < RETRY_AFTER_MS) return undefined
    const rounded: LngLat = [Number(p[0].toFixed(decimals)), Number(p[1].toFixed(decimals))]
    const job = this.fetcher(rounded)
      .catch(() => undefined)
      .then((ft) => {
        this.pending.delete(key)
        if (ft === undefined) {
          this.failedAt.set(key, Date.now())
          return undefined
        }
        this.failedAt.delete(key)
        store.set(key, ft)
        this.trim(store)
        if (store === this.map) this.save()
        this.emit()
        return ft
      })
    this.pending.set(key, job)
    return job
  }

  private trim(store: Map<string, number>) {
    // Least recently used go first.
    while (store.size > MAX_ENTRIES) store.delete(store.keys().next().value as string)
  }

  private saveTimer?: ReturnType<typeof setTimeout>
  private save() {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      void this.storage.set(CACHE_KEY, Object.fromEntries(this.map)).catch(() => undefined)
    }, 2000)
  }

  private emit() {
    this.listeners.forEach((l) => l())
  }
}

export async function fetchElevation(p: LngLat): Promise<number | undefined> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 8000)
  try {
    const res = await fetch(elevationUrl(p), { signal: ctl.signal, referrerPolicy: 'no-referrer' })
    if (!res.ok) return undefined
    return parseElevation(await res.json())
  } finally {
    clearTimeout(timer)
  }
}

export const elevations = new ElevationCache()
if (typeof window !== 'undefined') window.addEventListener('online', () => elevations.forgetFailures())
