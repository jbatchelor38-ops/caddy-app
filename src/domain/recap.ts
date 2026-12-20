import type { LogEntry } from './caddyLog'
import { KIND_NAMES } from './caddyLog'
import { scoreName, toParLabel, totals } from './scoring'
import type { GroupPlayer, Hole, HoleScore, LngLat, Shot } from './types'

/**
 * Everything on the round recap card: the score, the best shot and a few
 * stats, ready to draw. Kept apart from the drawing so it can be tested.
 */
export interface Recap {
  course: string
  /** "Lakes → Pines · White tees" */
  detail: string
  date: string
  strokes: number
  toPar: string
  holes: number
  played: number
  /** Out and In for 18 holes; one entry for 9. */
  nines: { name: string; strokes: number; par: number }[]
  /** Score name per hole, for the row of dots: 'eagle', 'birdie', 'par', 'bogey', 'double'. */
  dots: (string | null)[]
  stats: { label: string; value: string }[]
  best?: { title: string; detail: string }
  group: { name: string; strokes: number; toPar?: string; played: number }[]
}

export interface RecapInput {
  course: string
  nineNames: string[]
  tee: string
  at: number
  holes: Hole[]
  scores: HoleScore[]
  log: LogEntry[]
  shots: Shot[]
  group?: GroupPlayer[]
  yards: (a: LngLat, b: LngLat) => number
  fmt: (yards: number) => string
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The shot worth remembering: one you logged as good, else your longest measured one. */
export function bestShot(p: Pick<RecapInput, 'log' | 'shots' | 'holes' | 'scores' | 'yards' | 'fmt'>): Recap['best'] {
  const good = p.log.filter((e) => e.tags.includes('good'))
  // A good shot with words beats one without; a longer note says more.
  const pick = good.sort((a, b) => (b.note?.length ?? 0) - (a.note?.length ?? 0) || a.at - b.at)[0]
  if (pick) {
    const what = [pick.club, pick.yards !== undefined ? p.fmt(pick.yards) : ''].filter(Boolean).join(', ')
    return {
      title: `Hole ${pick.hole} · ${KIND_NAMES[pick.kind]}${what ? `, ${what}` : ''}`,
      detail: pick.note ?? 'Logged as a good shot',
    }
  }
  const measured = p.shots
    .filter((s) => s.to && !s.excluded && s.hole !== undefined)
    .map((s) => ({ s, y: p.yards(s.from, s.to!) }))
    .sort((a, b) => b.y - a.y)[0]
  if (measured && measured.y >= 100) {
    return { title: `Hole ${measured.s.hole} · ${measured.s.clubName}`, detail: `${p.fmt(measured.y)}, your longest of the round` }
  }
  // Else the best score against par.
  let best: { i: number; d: number } | undefined
  p.holes.forEach((h, i) => {
    const st = p.scores[i]?.strokes
    if (!st) return
    const d = st - h.par
    if (!best || d < best.d) best = { i, d }
  })
  if (best && best.d <= 0) {
    const h = p.holes[best.i]
    const name = scoreName(h.par + best.d, h.par)
    const label = h.par + best.d === 1 ? 'Hole in one' : name === 'par' ? 'Par' : name === 'birdie' ? 'Birdie' : 'Eagle'
    return { title: `Hole ${best.i + 1} · Par ${h.par}`, detail: `${label}, ${plural(h.par + best.d, 'stroke')}` }
  }
  return undefined
}

export function buildRecap(p: RecapInput): Recap {
  const t = totals(p.holes, p.scores)
  const halves = p.holes.length > 9 ? [[0, 9], [9, p.holes.length]] : [[0, p.holes.length]]
  const nines = halves.map(([a, b], i) => {
    const n = totals(p.holes, p.scores, a, b)
    return { name: p.nineNames[i] ?? (i ? 'In' : 'Out'), strokes: n.strokes, par: n.parPlayed }
  })
  const dots = p.holes.map((h, i) => {
    const st = p.scores[i]?.strokes
    return st ? scoreName(st, h.par) : null
  })
  const count = (names: string[]) => dots.filter((d) => d && names.includes(d)).length
  const stats: Recap['stats'] = []
  if (t.fairwayChances) stats.push({ label: 'Fairways', value: `${t.fairwaysHit}/${t.fairwayChances}` })
  if (t.girChances) stats.push({ label: 'Greens', value: `${t.greensInReg}/${t.girChances}` })
  const puttsEntered = p.scores.filter((s) => s.strokes && s.putts !== undefined).length
  if (puttsEntered) stats.push({ label: 'Putts', value: String(t.putts) })
  stats.push({ label: 'Birdies', value: String(count(['birdie', 'eagle'])) })
  stats.push({ label: 'Pars', value: String(count(['par'])) })
  if (stats.length < 5 && t.penalties) stats.push({ label: 'Penalties', value: String(t.penalties) })

  const group = (p.group ?? [])
    .map((g) => {
      let strokes = 0
      let par = 0
      let played = 0
      g.strokes.forEach((s, i) => {
        if (s === null || !p.holes[i]) return
        strokes += s
        par += p.holes[i].par
        played++
      })
      return { name: g.name, strokes, played, toPar: played ? toParLabel(strokes, par) : undefined }
    })
    .filter((g) => g.played > 0)

  return {
    course: p.course,
    detail: [p.nineNames.join(' → '), p.tee ? `${p.tee} tees` : ''].filter(Boolean).join(' · '),
    date: new Date(p.at).toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' }),
    strokes: t.strokes,
    toPar: toParLabel(t.strokes, t.parPlayed),
    holes: p.holes.length,
    played: t.holesPlayed,
    nines,
    dots,
    stats: stats.slice(0, 5),
    best: bestShot(p),
    group,
  }
}
