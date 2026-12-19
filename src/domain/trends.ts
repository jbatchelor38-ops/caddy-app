/**
 * Numbers over time for the Stats page: rolling averages, yearly summaries
 * and "nice" chart axes. Pure functions, no app data.
 */

export interface Point {
  at: number
  value: number
  /** Shown beside the date when the point is picked, e.g. the course. */
  note?: string
}

/** The average of each point and the n-1 before it, once there are n. */
export function rollingAverage(points: Point[], n: number): Point[] {
  const sorted = points.slice().sort((a, b) => a.at - b.at)
  const out: Point[] = []
  let sum = 0
  sorted.forEach((p, i) => {
    sum += p.value
    if (i >= n) sum -= sorted[i - n].value
    if (i >= n - 1) out.push({ at: p.at, value: Math.round((sum / n) * 10) / 10 })
  })
  return out
}

export interface YearSummary {
  year: number
  rounds: number
  average?: number
  best?: number
}

/** Rounds, average and best by calendar year, newest year first. */
export function byYear(points: Point[]): YearSummary[] {
  const years = new Map<number, number[]>()
  for (const p of points) {
    const y = new Date(p.at).getFullYear()
    const list = years.get(y)
    if (list) list.push(p.value)
    else years.set(y, [p.value])
  }
  return [...years]
    .map(([year, vals]) => ({
      year,
      rounds: vals.length,
      average: Math.round((vals.reduce((a, v) => a + v, 0) / vals.length) * 10) / 10,
      best: Math.min(...vals),
    }))
    .sort((a, b) => b.year - a.year)
}

/** Round axis ticks (steps of 1, 2, 5 or 10 times a power of ten) covering lo..hi. */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return []
  if (lo === hi) {
    lo -= 1
    hi += 1
  }
  const raw = (hi - lo) / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow
  // Huge or tiny values from a damaged save: draw no axis rather than loop.
  if (!(step > 0) || !Number.isFinite(step) || (hi - lo) / step > 50) return []
  const start = Math.floor(lo / step + 1e-9)
  const end = Math.ceil(hi / step - 1e-9)
  // At very large values i + 1 === i, so count steps rather than trust the loop.
  if (!(end - start <= 50) || start + 1 === start) return []
  const ticks: number[] = []
  for (let i = start; i <= end; i++) ticks.push(Math.round(i * step * 1000) / 1000)
  return ticks
}

/**
 * Better or worse lately: the last n against the n before them. Returns
 * the change (recent minus earlier), or nothing without 2n points.
 */
export function recentChange(points: Point[], n: number): number | undefined {
  const sorted = points.slice().sort((a, b) => a.at - b.at)
  if (sorted.length < 2 * n) return undefined
  const mean = (ps: Point[]) => ps.reduce((a, p) => a + p.value, 0) / ps.length
  return Math.round((mean(sorted.slice(-n)) - mean(sorted.slice(-2 * n, -n))) * 10) / 10
}
