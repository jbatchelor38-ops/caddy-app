import { guessKind, KIND_NAMES, MAX_NOTE } from '../domain/caddyLog'
import type { LogEntry } from '../domain/caddyLog'
import { clubIn, noteTold, plainWords } from '../domain/spoken'
import type { Course, Round } from '../domain/types'
import type { AppData } from './data'
import { setShotUse, shotForNote, shotUse } from './game'
import { addLogEntry, holeLog, removeLogEntry, whereInRound } from './log'
import type { ShotUse } from './game'

export interface SavedNote {
  id: string
  at: number
  /** Hole of the round, from 1. */
  hole: number
  words: string
  /** "Hole 4, approach, 7 Iron" */
  about: string
  /** What else it changed, in words. */
  also?: string
  /** The shot it went with, and how that shot counted before. */
  shot?: { id: string; was: ShotUse }
}

export interface NoteSpot {
  round: Round
  course: Course | undefined
  hole: number
  par: number
  onTee: boolean
  /** The club in hand, when neither you nor a tracked shot names one. */
  club?: string
}

/**
 * Keeps what you said as a note, tied to the shot it's about. It saves right
 * away: you say it once and put the phone down. Fixing or taking it back is
 * one tap after, through the SavedNote this returns.
 */
export function saveSpokenNote(d: AppData, text: string, spot: NoteSpot, id: string, now = Date.now()): { data: AppData; saved: SavedNote } {
  const { round, course, hole } = spot
  const told = noteTold(text)
  const note = told.note.slice(0, MAX_NOTE)
  const said = clubIn(plainWords(note), d.bag)?.name
  const near = shotForNote(d, round, hole, now)
  const free = near && !d.log.some((e) => e.shotId === near.id) ? near : undefined
  // You named a different club, so it isn't about that shot.
  const shot = free && said && free.clubName !== said ? undefined : free
  const kind = shot
    ? d.shots.some((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole && s.at < shot.at) ? 'approach' : 'tee'
    : near && !spot.onTee && d.shots.some((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole && s.id !== near.id) ? 'approach'
      : guessKind(holeLog(d, round.id, hole), spot.par, spot.onTee)
  const club = said ?? shot?.clubName ?? spot.club
  const entry: Omit<LogEntry, 'id' | 'at'> = {
    roundId: round.id,
    hole,
    kind,
    tags: told.tags,
    note,
    ...(club ? { club } : {}),
    ...(told.yards !== undefined ? { yards: told.yards } : {}),
    ...(shot ? { shotId: shot.id } : {}),
    ...whereInRound(round, course, hole),
  }
  const added = addLogEntry(d, entry, now, id)
  const also = !shot ? undefined
    : told.mishit ? `Your ${shot.clubName} is marked as a mishit, so it stays out of your distances.`
      : told.part ? `Your ${shot.clubName} is marked as a part swing, so it stays out of your distances.`
        : undefined
  return {
    data: shot && told.part ? setShotUse(added, shot.id, 'part') : added,
    saved: {
      id,
      at: now,
      hole,
      words: note,
      about: [`Hole ${hole}`, KIND_NAMES[kind].toLowerCase(), club].filter(Boolean).join(', '),
      ...(also ? { also } : {}),
      ...(shot ? { shot: { id: shot.id, was: shotUse(shot) } } : {}),
    },
  }
}

/** As if it was never said. */
export function undoSpokenNote(d: AppData, n: SavedNote): AppData {
  if (!d.log.some((e) => e.id === n.id)) return d
  const back = removeLogEntry(d, n.id)
  return n.shot && n.also ? setShotUse(back, n.shot.id, n.shot.was) : back
}
