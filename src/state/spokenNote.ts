import { guessKind, isMishit, KIND_NAMES, MAX_NOTE, TAG_NAMES } from '../domain/caddyLog'
import type { LogEntry, LogKind } from '../domain/caddyLog'
import { shotStory } from '../domain/shotStory'
import { clubIn, noteTold, plainWords } from '../domain/spoken'
import { atTee } from '../domain/tee'
import type { Course, Round, Shot } from '../domain/types'
import type { AppData } from './data'
import { pendingShot, setShotUse, shotForNote, shotUse } from './game'
import type { ShotUse } from './game'
import { addLogEntry, holeLog, removeLogEntry, whereInRound } from './log'

/** What was kept for one shot. */
export interface SavedPart {
  id: string
  /** "Tee shot, Driver" */
  about: string
  /** "Mishit" and what was heard: "Fat, right". */
  heard?: string
  /** What else it changed, in words. */
  also?: string
  /** The shot it went with, and how that shot counted before. */
  shot?: { id: string; was: ShotUse }
}

export interface SavedNote {
  id: string
  at: number
  /** Hole of the round, from 1. */
  hole: number
  words: string
  /** One for each shot you talked about. */
  parts: SavedPart[]
}

export interface NoteSpot {
  round: Round
  course: Course | undefined
  hole: number
  par: number
  onTee: boolean
  /** The club in hand, when neither you nor a tracked shot names one. */
  club?: string
  /** A score was in there too, and has its own card: putts stay with it. */
  scored?: boolean
}

/** Just tapped At My Ball: that shot isn't hit yet, so nothing you say is about it. */
const JUST_TAPPED_MS = 15_000

/** This hole's tracked shots, in the order you hit them. */
function hitShots(d: AppData, round: Round, hole: number, now: number): Shot[] {
  const mine = d.shots.filter((s) => s.roundId === round.id && s.source === 'app' && s.hole === hole).sort((a, b) => a.at - b.at)
  const p = pendingShot(d, round, hole, now)
  return p && mine.length > 1 && now - p.at < JUST_TAPPED_MS ? mine.filter((s) => s !== p) : mine
}

/**
 * Keeps what you said as a note, each piece tied to the shot it's about. It
 * saves right away: you say it once and put the phone down. Fixing or taking
 * it back is one tap after, through the SavedNote this returns.
 */
export function saveSpokenNote(d: AppData, text: string, spot: NoteSpot, id: string, now = Date.now()): { data: AppData; saved: SavedNote } {
  const { round, course, hole } = spot
  const note = noteTold(text).note.slice(0, MAX_NOTE)
  const hit = hitShots(d, round, hole, now)
  const at = whereInRound(round, course, hole)
  const view = at && course?.nines[at.nine]?.holes[(hole - 1) % 9]
  const teeTracked = !hit.length || !view?.tee || atTee(view, hit[0].phone ?? hit[0].from)
  const story = shotStory(note, d.bag, hit.map((s) => ({ club: s.clubName, part: s.partial })), teeTracked)
    .filter((p, _i, all) => !(spot.scored && p.kind === 'putt' && all.length > 1))
  const near = shotForNote(d, round, hole, now)
  const free = near && !d.log.some((e) => e.shotId === near.id) ? near : undefined
  let data = d
  const parts = story.map((p, i): SavedPart => {
    // One shot keeps your words whole; a longer story is shared out.
    const words = story.length > 1 ? p.words.replace(/^./, (c) => c.toUpperCase()) : note
    const told = noteTold(words)
    const tags = p.tags
    const said = clubIn(plainWords(words), d.bag)?.name
    // Named: that shot, or none of them when it wasn't tracked. A chip that wasn't is most likely the last one.
    const guess = !p.named || (story.length === 1 && p.kind === 'short')
    const shot = p.shot !== undefined ? hit[p.shot] : guess && free && (!said || free.clubName === said) ? free : undefined
    const first = shot ? hit.indexOf(shot) <= 0 && teeTracked : undefined
    const kind: LogKind = p.kind ?? (shot
      ? first ? 'tee' : 'approach'
      : hit.length > 1 && !spot.onTee ? 'approach' : guessKind(holeLog(d, round.id, hole), spot.par, spot.onTee))
    const club = kind === 'putt' ? undefined : shot?.clubName ?? said ?? (p.named ? undefined : spot.club)
    const mishit = isMishit({ tags })
    const part = Boolean(told.part) && !mishit
    const entry: Omit<LogEntry, 'id' | 'at'> = {
      roundId: round.id,
      hole,
      kind,
      tags,
      note: words,
      ...(club ? { club } : {}),
      ...(told.yards !== undefined ? { yards: told.yards } : {}),
      ...(shot ? { shotId: shot.id } : {}),
      ...at,
    }
    const pid = i ? `${id}-${i + 1}` : id
    const was = shot && shotUse(data.shots.find((s) => s.id === shot.id)!)
    data = addLogEntry(data, entry, now + i, pid)
    if (shot && part && was === 'clean') data = setShotUse(data, shot.id, 'part')
    const heard = tags.map((t) => TAG_NAMES[t]).join(', ')
    const also = !shot ? undefined
      : mishit ? `Marked as a mishit, so it stays out of your ${shot.clubName} distances.`
        : part && was === 'clean' ? `Marked as a part swing, so it stays out of your ${shot.clubName} distances.`
          : undefined
    return {
      id: pid,
      about: [KIND_NAMES[kind], club].filter(Boolean).join(', '),
      ...(heard ? { heard } : {}),
      ...(also ? { also } : {}),
      ...(shot && was ? { shot: { id: shot.id, was } } : {}),
    }
  })
  return { data, saved: { id, at: now, hole, words: note, parts } }
}

/** As if it was never said. */
export function undoSpokenNote(d: AppData, n: SavedNote): AppData {
  return n.parts.reduceRight((x, p) => {
    if (!x.log.some((e) => e.id === p.id)) return x
    const back = removeLogEntry(x, p.id)
    return p.shot && p.also ? setShotUse(back, p.shot.id, p.shot.was) : back
  }, d)
}
