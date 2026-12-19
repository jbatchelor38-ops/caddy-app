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
  const q = new URLSearchParams({ x: p[0].toFixed(6), y: p[1].toFixed(6), units: 'Feet', wkid: '4326', includeDate: 'false' })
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

export class ElevationCache {
  private map = new Map<string, number>()
  private pending = new Map<string, Promise<number | undefined>>()
  private listeners = new Set<Listener>()
  private loaded: Promise<void>
  private storage = createStorage()

  private fetcher: (p: LngLat) => Promise<number | undefined>

  constructor(fetcher: (p: LngLat) => Promise<number | undefined> = fetchElevation) {
    this.fetcher = fetcher
    this.loaded = this.storage
      .get<Record<string, number>>(CACHE_KEY)
      .then((saved) => {
        if (saved && typeof saved === 'object') {
          for (const [k, v] of Object.entries(saved)) if (typeof v === 'number' && Number.isFinite(v)) this.map.set(k, v)
          this.emit()
        }
      })
      .catch(() => undefined)
  }

  peek(key: string): number | undefined {
    return this.map.get(key)
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l)
    return () => {
      this.listeners.delete(l)
    }
  }

  /** Looks a spot up (once at a time per spot). Failures aren't cached, so it retries next time. */
  async get(p: LngLat, decimals: 4 | 5 = 5): Promise<number | undefined> {
    await this.loaded
    const key = elevationKey(p, decimals)
    if (this.map.has(key)) return this.map.get(key)
    const inFlight = this.pending.get(key)
    if (inFlight) return inFlight
    const job = this.fetcher(p)
      .catch(() => undefined)
      .then((ft) => {
        this.pending.delete(key)
        if (ft !== undefined) {
          this.map.set(key, ft)
          this.trim()
          this.save()
          this.emit()
        }
        return ft
      })
    this.pending.set(key, job)
    return job
  }

  private trim() {
    // A Map keeps insertion order, so the oldest go first.
    while (this.map.size > MAX_ENTRIES) this.map.delete(this.map.keys().next().value as string)
  }

  private saveTimer?: ReturnType<typeof setTimeout>
  private save() {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      void this.storage.set(CACHE_KEY, Object.fromEntries(this.map)).catch(() => undefined)
    }, 1000)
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
