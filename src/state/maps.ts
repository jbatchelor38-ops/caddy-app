import type { Course, Hole } from '../domain/types'
import { trueMiddle } from '../geo/geo'
import { STAR_HILL_ID } from '../data/starHill'
import { STAR_HILL_MAP } from '../data/starHillMap'

/**
 * Hole maps (tees, greens, fairway targets and hazards) take real work to
 * tap in, so they get a second, separate home on the phone: the map vault.
 * It holds a copy of every course with anything mapped, written each time a
 * course is saved. When the app opens and finds holes that lost their maps,
 * it fills them back in from the vault. A hole you clear on purpose is
 * cleared in the vault too, so it doesn't come back.
 */
export interface MapVault {
  version: 1
  savedAt: number
  courses: Course[]
}

/** True when a hole has any point you placed on it. */
export function holeMapped(h: Hole): boolean {
  return Boolean(h.tee || h.fairway || h.green?.front || h.green?.middle || h.green?.back || h.hazards?.length)
}

export function mappedHoleCount(c: Course): number {
  return c.nines.reduce((n, nine) => n + nine.holes.filter(holeMapped).length, 0)
}

/** What a hole still needs before the app can give front, middle and back yardages and know the tee. */
export function missingOnHole(h: Hole): string[] {
  const g = h.green
  return [!h.tee && 'tee', !g.front && 'front', !trueMiddle(g) && 'middle', !g.back && 'back'].filter((x): x is string => Boolean(x))
}

export type HoleMapStatus = 'full' | 'partial' | 'none'

/** Full means the tee and the whole green: front, middle and back. Anything less is only partly mapped. */
export function holeMapStatus(h: Hole): HoleMapStatus {
  if (!missingOnHole(h).length) return 'full'
  return holeMapped(h) ? 'partial' : 'none'
}

export function courseMapStatus(c: Course): { full: number; partial: number; total: number } {
  const all = c.nines.flatMap((n) => n.holes.map(holeMapStatus))
  return { full: all.filter((s) => s === 'full').length, partial: all.filter((s) => s === 'partial').length, total: all.length }
}

/** "All 27 holes mapped", "12 of 18 mapped, 2 partly" or "No holes mapped". */
export function mapStatusLabel(c: Course): string {
  const { full, partial, total } = courseMapStatus(c)
  if (full === total) return `All ${total} holes mapped`
  if (!full && !partial) return 'No holes mapped'
  return `${full} of ${total} mapped${partial ? `, ${partial} partly` : ''}`
}

/** The vault copy of the courses: only those with something mapped. */
export function vaultOf(courses: Course[], now = Date.now()): MapVault {
  return { version: 1, savedAt: now, courses: courses.filter((c) => mappedHoleCount(c) > 0) }
}

/** The map parts of a hole, for copying onto another copy of the same hole. */
function mapParts(h: Hole): Partial<Hole> {
  const out: Partial<Hole> = { green: { ...h.green } }
  if (h.tee) out.tee = h.tee
  if (h.fairway) out.fairway = h.fairway
  if (h.hazards?.length) out.hazards = h.hazards
  if (h.fromOsm) out.fromOsm = true
  return out
}

const nineKey = (name: string) => name.trim().toLowerCase()

/**
 * Fills holes that have no map from a saved copy of the same course. Holes
 * are matched by nine name and hole number, so it still works if the nines
 * were reordered. A hole that has any map of its own is left alone. A
 * mapped course that's missing altogether is added back.
 */
export function restoreMaps(courses: Course[], saved: Course[]): { courses: Course[]; restored: number } {
  let restored = 0
  const out = courses.map((c) => {
    const from = saved.find((s) => s.id === c.id)
    if (!from) return c
    let changed = false
    const nines = c.nines.map((n) => {
      const src = from.nines.find((x) => nineKey(x.name) === nineKey(n.name))
      if (!src) return n
      const holes = n.holes.map((h) => {
        if (holeMapped(h)) return h
        const s = src.holes.find((x) => x.number === h.number)
        if (!s || !holeMapped(s)) return h
        restored++
        changed = true
        return { ...h, ...mapParts(s) }
      })
      return changed ? { ...n, holes } : n
    })
    return changed ? { ...c, nines } : c
  })
  for (const s of saved) {
    if (out.some((c) => c.id === s.id) || mappedHoleCount(s) === 0) continue
    out.push(s)
    restored += mappedHoleCount(s)
  }
  return { courses: restored ? out : courses, restored }
}

/** Reads a vault from storage, keeping it only if it has the right shape. */
export function readVault(v: unknown): MapVault | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const o = v as Record<string, unknown>
  if (o.version !== 1 || typeof o.savedAt !== 'number' || !Array.isArray(o.courses)) return undefined
  return { version: 1, savedAt: o.savedAt, courses: o.courses as Course[] }
}

/** Star Hill exactly as the app ships it, with nothing moved, added or cleared. */
export function isBuiltInMap(c: Course, baked = STAR_HILL_MAP): boolean {
  if (c.id !== STAR_HILL_ID || !baked.length) return false
  const points = (h: Partial<Hole> | undefined) => JSON.stringify([h?.tee, h?.fairway, h?.green?.front, h?.green?.middle, h?.green?.back, (h?.hazards ?? []).map((z) => [z.kind, z.a, z.b])])
  return c.nines.every((n) => {
    const src = baked.find((b) => nineKey(b.name) === nineKey(n.name))
    return n.holes.every((h) => points(h) === points(src?.holes.find((x) => x.number === h.number)))
  })
}

/**
 * A Star Hill with nothing mapped (a fresh install) takes the map built into
 * the app. Any hole you've mapped yourself means it's yours, and it's left alone.
 */
export function withBuiltInStarHill(courses: Course[], baked = STAR_HILL_MAP): { courses: Course[]; restored: number } {
  const c = courses.find((x) => x.id === STAR_HILL_ID)
  if (!c || !baked.length || mappedHoleCount(c) > 0) return { courses, restored: 0 }
  const src = { ...c, nines: baked.map((n) => ({ name: n.name, holes: n.holes.map((h) => ({ par: 0, ...h })) })) }
  return restoreMaps(courses, [src])
}
