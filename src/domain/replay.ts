import { isPutter } from './bag'
import { bearingBetween, trueMiddle, yardsBetween } from '../geo/geo'
import type { LogEntry } from './caddyLog'
import { fromLie } from './lie'
import { measureShot } from './learning'
import { windComponents } from './playsLike'
import type { Hole, HoleScore, LngLat, Shot } from './types'

/**
 * A finished round, shot by shot, from what was recorded: where each shot
 * started and stopped, the club, and the notes. It never fills in a shot
 * that wasn't tracked: it says one is missing.
 */

/** A shot starting this far from where the last one stopped means there was one in between. */
const GAP_YARDS = 25

export interface ReplayShot {
  /** 1 for the first tracked shot on the hole. Not the stroke number: some may be missing. */
  n: number
  shot: Shot
  /** Start to finish in a straight line. Missing when the finish wasn't marked. */
  yards?: number
  /** Yards from the middle of the green where it stopped. */
  left?: number
  /** Against where you aimed: + is right and long. */
  side?: number
  depth?: number
  /** There's at least one shot missing just before this one. */
  gapBefore: boolean
  notes: LogEntry[]
}

export interface ReplayHole {
  /** In the round, from 0. */
  index: number
  hole: Hole
  score: HoleScore
  shots: ReplayShot[]
  /** Notes about the hole that aren't tied to a tracked shot. */
  notes: LogEntry[]
  /** What isn't here, in plain words. */
  missing?: string
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

function missingWords(score: HoleScore, shots: ReplayShot[]): string | undefined {
  const tracked = shots.length
  if (!tracked) return 'No shots were tracked on this hole.'
  const unmarked = shots.filter((s) => s.yards === undefined).length
  const parts: string[] = []
  if (score.strokes && score.putts !== undefined && score.putts <= score.strokes) {
    const others = score.strokes - score.putts - (score.penalties ?? 0) - tracked
    if (others > 0) parts.push(`${count(others, 'more stroke')} before the putts ${others === 1 ? "wasn't" : "weren't"} tracked.`)
  } else if (score.strokes && score.strokes > tracked) {
    parts.push(`${tracked} of ${score.strokes} strokes were tracked.`)
  }
  if (unmarked) parts.push(`Where ${unmarked === 1 ? 'one shot' : count(unmarked, 'shot')} finished wasn't marked.`)
  return parts.join(' ') || undefined
}

export function replayRound(p: { holes: Hole[]; scores: HoleScore[]; shots: Shot[]; log: LogEntry[] }): ReplayHole[] {
  return p.holes.map((hole, index) => {
    const middle = trueMiddle(hole.green)
    const mine = p.shots.filter((s) => s.hole === index + 1).sort((a, b) => a.at - b.at)
    const notes = p.log.filter((e) => e.hole === index + 1).sort((a, b) => a.at - b.at)
    const shots = mine.map((shot, i): ReplayShot => {
      const r = measureShot(shot)
      const before = mine[i - 1]
      const gapBefore = before
        ? Boolean(before.to && yardsBetween(before.to, shot.from) > GAP_YARDS)
        : Boolean(hole.tee && yardsBetween(hole.tee, shot.from) > GAP_YARDS * 2)
      return {
        n: i + 1,
        shot,
        ...(r ? { yards: r.yards } : {}),
        ...(shot.to && middle ? { left: yardsBetween(shot.to, middle) } : {}),
        ...(r?.lateral !== undefined ? { side: r.lateral, depth: r.depth } : {}),
        gapBefore,
        notes: notes.filter((e) => e.shotId === shot.id),
      }
    })
    const score = p.scores[index] ?? {}
    return { index, hole, score, shots, notes: notes.filter((e) => !mine.some((s) => s.id === e.shotId)), missing: missingWords(score, shots) }
  })
}

/** "Mishit", "4 right and 6 short of your aim". */
export function shotResult(s: ReplayShot, fmt: (yards: number) => string): string | undefined {
  if (s.yards === undefined) return "Finish wasn't marked"
  if (isPutter({ name: s.shot.clubName })) return undefined
  if (s.shot.partial) return 'Part swing'
  const bits: string[] = []
  if (s.shot.excluded) bits.push('Mishit')
  if (s.side !== undefined && s.depth !== undefined) {
    const off = [
      Math.abs(s.side) >= 3 ? `${fmt(Math.abs(s.side))} ${s.side > 0 ? 'right' : 'left'}` : '',
      Math.abs(s.depth) >= 3 ? `${fmt(Math.abs(s.depth))} ${s.depth > 0 ? 'long' : 'short'}` : '',
    ].filter(Boolean)
    bits.push(off.length ? `${off.join(' and ')} of your aim` : 'right at your aim')
  }
  if (!bits.length) return undefined
  const text = bits.join(', ')
  return text[0].toUpperCase() + text.slice(1)
}

/** What it was hit from and in: "Light rough", "Played like 158 yd", "Wind 9 mph, into you". */
export function shotConditions(s: Shot, fmt: (yards: number) => string): string[] {
  const out: string[] = []
  if (s.lie) out.push(fromLie(s.lie).replace(/^./, (c) => c.toUpperCase()))
  if (s.playsLike !== undefined && s.aimYards !== undefined && Math.abs(s.playsLike - s.aimYards) >= 2) out.push(`${fmt(s.aimYards)} played like ${fmt(s.playsLike)}`)
  const toward: LngLat | undefined = s.aim ?? s.to
  if (s.wind && s.wind.mph >= 3 && toward) {
    const { head, cross } = windComponents(s.wind.mph, s.wind.from, bearingBetween(s.from, toward))
    const way = Math.abs(head) >= Math.abs(cross) ? (head > 0 ? 'into you' : 'helping') : cross > 0 ? 'from the right' : 'from the left'
    out.push(`Wind ${Math.round(s.wind.mph)} mph ${way}`)
  }
  if (s.tempF !== undefined) out.push(`${Math.round(s.tempF)}\u00b0F`)
  return out
}

/** The caddy's club, when it was recorded: whether you took it or hit something else. */
export function adviceTaken(s: Shot): { club: string; taken: boolean } | undefined {
  return s.advised ? { club: s.advised, taken: s.advised.trim().toLowerCase() === s.clubName.trim().toLowerCase() } : undefined
}
