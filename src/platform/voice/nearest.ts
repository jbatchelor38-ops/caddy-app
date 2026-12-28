/**
 * Keeps the closest voice. Someone talking a few steps away is clearly quieter
 * than you are, but the engine writes their words down too. This works out how
 * loud you were, and quiets whatever was well below that. When nobody else
 * was talking it leaves the sound alone.
 */

/** Seconds in one piece of sound to judge. Everything below counts in pieces. */
const PIECE = 0.0427
/** Around your words: what a soft first or last sound needs, at most. */
const BEFORE = 6
const AFTER = 8
/** A shorter dip than this is still you. */
const GAP = 12
/** Kept after your last word, so the engine can finish it. */
const TAIL = 30
/** Someone else, not an echo or a click: about a third of a second. */
const OTHERS = 8

const db = (s: Float32Array, from: number, to: number) => {
  let sum = 0
  for (let i = from; i < to; i++) sum += s[i] * s[i]
  return 10 * Math.log10(sum / Math.max(1, to - from) + 1e-18)
}
const sorted = (a: number[]) => a.slice().sort((x, y) => x - y)

export interface Nearest {
  sound: Float32Array
  /** The parts that are you, in seconds. */
  you: [number, number][]
}

/** The sound with everything well below you quieted, or nothing when there was nothing to quiet. */
export function nearest(sound: Float32Array, rate: number): Nearest | undefined {
  const size = Math.round(rate * PIECE)
  const count = Math.floor(sound.length / size)
  if (count < 2 * OTHERS) return undefined
  const level = Array.from({ length: count }, (_, i) => db(sound, i * size, (i + 1) * size))
  // Two loud pieces in a row are a voice; one can be a click.
  const steady = level.map((l, i) => Math.min(l, level[Math.max(0, i - 1)]))
  const yours = sorted(steady)[count - 6]
  const heard = (l: number) => l > yours - 28 && l > -50

  // How far below you the others are sets where to draw the line.
  const aroundYou = new Array<boolean>(count).fill(false)
  const mark = (within: number, before: number, after: number) => steady.forEach((l, i) => {
    if (l > yours - within) aroundYou.fill(true, Math.max(0, i - before), i + after + 1)
  })
  mark(5, 8, 10)
  const others = sorted(steady.filter((l, i) => !aroundYou[i] && heard(l)))
  if (others.length < OTHERS) return undefined
  const line = yours - Math.min(10, Math.max(4, (yours - others[Math.floor((others.length - 1) * 0.9)]) / 2))

  const loud = steady.flatMap((l, i) => (l > line ? [i] : []))
  const last = loud[loud.length - 1]
  const end = Math.min(count, last + TAIL)
  aroundYou.fill(false)
  loud.forEach((i) => aroundYou.fill(true, Math.max(0, i - BEFORE), i + AFTER + 1))
  if (level.filter((l, i) => i < end && !aroundYou[i] && heard(l)).length < OTHERS) return undefined

  const runs: [number, number][] = []
  for (const i of loud) {
    const run = runs[runs.length - 1]
    if (run && i - run[1] <= GAP) run[1] = i
    else runs.push([i, i])
  }
  // Out to the dip on either side of your words. Past it, a rise is someone else.
  const dip = (from: number, step: 1 | -1, most: number) => {
    let low = level[from]
    let at = from
    for (let n = 1; n <= most; n++) {
      const i = from + n * step
      if (i < 0 || i >= count || (n > 1 && level[i] > low + 1)) break
      if (level[i] <= low || n === 1) at = i
      low = Math.min(low, level[i])
    }
    return at
  }
  const out = new Float32Array(end * size)
  // A faint hiss, not dead silence: the engine expects a room.
  for (let i = 0; i < out.length; i++) out[i] = (Math.random() - 0.5) * 0.0027
  const parts = runs.map(([a, b]): [number, number] => {
    const from = dip(a, -1, BEFORE) * size
    const to = Math.min(end, dip(b, 1, AFTER) + 1) * size
    out.set(sound.subarray(from, to), from)
    return [from / rate, to / rate]
  })
  return { sound: out, you: parts }
}
