import { trueMiddle, yardsBetween } from '../geo/geo'
import type { ReplayHole } from './replay'
import type { LngLat } from './types'

/**
 * A hole's tracked shots from the side, as places along the ground from 0
 * (the tee, or the farthest shot from the green) to 1 (the far end). Only
 * the places are measured. How high a shot is drawn is for looks: GPS
 * doesn't measure height.
 */
export interface HolePicture {
  shots: PictureShot[]
  /** Where the middle of the green is. Missing when it isn't mapped. */
  flag?: number
  /** Where the tee is, when it's mapped along with the green. */
  tee?: number
}
export interface PictureShot {
  id: string
  n: number
  from: number
  /** Missing until the finish is marked. */
  to?: number
  yards?: number
  /** Where the untracked stretch before this shot begins. */
  gapFrom?: number
}

/** Past the green when it stopped on the far side of it from where it was hit. */
function past(from: LngLat, to: LngLat, middle: LngLat): boolean {
  const across = Math.cos((middle[1] * Math.PI) / 180) ** 2
  return (middle[0] - from[0]) * (to[0] - middle[0]) * across + (middle[1] - from[1]) * (to[1] - middle[1]) > 0
}

export function holePicture(h: ReplayHole): HolePicture {
  const middle = trueMiddle(h.hole.green)
  const tee = middle && h.hole.tee
  // Yards along the hole, with the middle of the green at 0 and the tee behind it.
  // Without a mapped green, the shots are laid end to end from the first one.
  let end = 0
  const raw = h.shots.map((s, i) => {
    const { from, to } = s.shot
    const before = h.shots[i - 1]?.shot.to
    if (middle) {
      const start = before && past(h.shots[i - 1].shot.from, before, middle) && !s.gapBefore ? yardsBetween(before, middle) : -yardsBetween(from, middle)
      const stop = to && yardsBetween(to, middle) * (past(from, to, middle) ? 1 : -1)
      return { s, start, stop }
    }
    const start = before ? end + (s.gapBefore ? yardsBetween(before, from) : 0) : 0
    end = start + (s.yards ?? 0)
    return { s, start, stop: to && end }
  })
  const teeAt = tee ? -yardsBetween(tee, middle!) : undefined
  const all = [...raw.flatMap((r) => [r.start, r.stop ?? r.start]), ...(middle ? [0] : []), ...(teeAt !== undefined ? [teeAt] : [])]
  const low = Math.min(...all)
  const span = Math.max(...all) - low || 1
  const at = (y: number) => (y - low) / span
  return {
    ...(middle ? { flag: at(0) } : {}),
    ...(teeAt !== undefined ? { tee: at(teeAt) } : {}),
    shots: raw.map(({ s, start, stop }, i) => {
      const gap = s.gapBefore ? (i ? raw[i - 1].stop : teeAt) : undefined
      return {
        id: s.shot.id,
        n: s.n,
        from: at(start),
        ...(stop !== undefined ? { to: at(stop) } : {}),
        ...(s.yards !== undefined ? { yards: s.yards } : {}),
        ...(gap !== undefined ? { gapFrom: at(gap) } : {}),
      }
    }),
  }
}

/**
 * Where each number goes: at the top of its arc, or the nearest free spot
 * when a few short shots around the green would pile their numbers up.
 */
export function placeNumbers(tops: { x: number; y: number }[], box: { width: number; top: number; bottom: number }, size = 26): { x: number; y: number }[] {
  const put: { x: number; y: number }[] = []
  const steps = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8]
  const tries = steps.flatMap((i) => steps.map((j) => ({ dx: (i * size) / 2, dy: (j * size) / 2 }))).sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))
  const hold = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
  for (const t of tops) {
    const home = { x: hold(t.x, size / 2, box.width - size / 2), y: hold(t.y, box.top, box.bottom) }
    const free = tries
      .map(({ dx, dy }) => ({ x: home.x + dx, y: home.y + dy }))
      .find((p) => p.x >= size / 2 && p.x <= box.width - size / 2 && p.y >= box.top && p.y <= box.bottom && put.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= size))
    put.push(free ?? home)
  }
  return put
}
