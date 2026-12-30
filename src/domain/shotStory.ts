import { isMishit, readSpoken } from './caddyLog'
import type { LogKind, LogTag } from './caddyLog'
import { clubIn, plainWords } from './spoken'
import type { Club } from './types'

/**
 * One note, more than one shot: "sliced my drive into the trees, then
 * chunked my second". Splits it where the talk moves on to another shot, and
 * says which shot each piece is about, so a chunk on the second never marks
 * the drive as a mishit.
 */

/** A shot tracked on the hole, in the order they were hit. */
export interface Tracked { club: string; part?: boolean }

export interface StoryPart {
  /** Your words for this shot. */
  words: string
  tags: LogTag[]
  /** Place in the tracked shots. Left out when it isn't one of them. */
  shot?: number
  kind?: LogKind
  /** You said which shot it was. */
  named: boolean
}

type Cue =
  | { is: 'nth'; n: number }
  | { is: 'club'; shot: number }
  | { is: 'this' | 'next' | 'approach' | 'short' | 'putt' | 'both' }
interface Found { cue: Cue; from: number; to: number }

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth']
const DIGITS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']
const NTH = [...ORDINALS, ...DIGITS].join('|')
const nth = (w: string) => (ORDINALS.includes(w) ? ORDINALS.indexOf(w) : DIGITS.indexOf(w)) + 1

const CUES: [RegExp, (m: RegExpMatchArray) => Cue][] = [
  [/\b(?:tee ?shot|opening shot|(?<!to )drive(?! (?:the|it|that)\b)|off the tee)\b/g, () => ({ is: 'nth', n: 1 })],
  [new RegExp(`\\b(${NTH}) (?:shot|swing|one)\\b|\\bmy (${NTH})\\b(?! (?:putt|cut|hole|chip|pitch|nine|round|time|birdie|par|bogey|green|fairway))`, 'g'), (m) => ({ is: 'nth', n: nth(m[1] ?? m[2]) })],
  [/\b(?:next|following) (?:shot|one|swing)\b|\bthe next$|\bafter that\b/g, () => ({ is: 'next' })],
  [/\b(?:this|that|last|latest) (?:shot|one|swing)\b/g, () => ({ is: 'this' })],
  [/\bapproach(?! wedge)(?: shot)?\b/g, () => ({ is: 'approach' })],
  [/\b(?:chip|pitch|flop|bunker shot|sand shot|bump and run)\b(?! (?:in|out)\b)/g, () => ({ is: 'short' })],
  [/\bputt(?:s|ed)?\b/g, () => ({ is: 'putt' })],
  [/\bboth\b/g, () => ({ is: 'both' })],
]
const STRUCK = 'hit|chunked|topped|thinned|bladed|skulled|shanked|duffed|skied|pulled|pushed|sliced|hooked|smoked|crushed|striped|flushed|pured|punched|chipped|pitched|hacked|blasted|splashed|laid up|caught|muffed|whiffed|yanked|blocked|faded|drew'
/** "Then chunked it": the next shot, though you didn't name it. */
const THEN = new RegExp(`^(?:and |but |so )*then (?:i )?(?:just |had to |kind of |sort of )?(?:${STRUCK})\\b`)
const JOIN = /^(?:and|then|but|so|while)$/
/** "Better than my drive" isn't about the drive. */
const ASIDE = /\b(?:than|like|as|after|before|since)(?: (?:my|the|a|that|good|bad|great))*$/
const HINDSIGHT = /\b(?:should|could|would)(?: have|ve)|\binstead\b|\bwish\b/
/** What comes with a shot's name: "I chunked my", "on the". */
const LEAD = new RegExp(`(?:\\b(?:i |just )?(?:${STRUCK}|had|on|with) )?(?:(?:my|the|a|that|good|great|nice|bad|poor|terrible|solid|really|pretty) )*$`)
const FILLER = /\b(?:and|then|but|so|i|my|the|a|on|with|both|was|were|shot|shots|one|of|them)\b/g

const clean = (w: string) => w.toLowerCase().replace(/[\u2019']/g, '').replace(/[^a-z0-9]+/g, '')

function cuesIn(t: string, bag: Club[], tracked: Tracked[]): Found[] {
  const found: Found[] = CUES.flatMap(([re, make]) => [...t.matchAll(re)].map((m) => ({ cue: make(m), from: m.index, to: m.index + m[0].length })))
  if (!HINDSIGHT.test(t)) {
    const words = t.split(' ')
    let at = 0
    let taken = 0
    words.forEach((w, i) => {
      const from = at
      at += w.length + 1
      if (i < taken) return
      // The longest name first: "pitching wedge", "56 degree wedge".
      for (const n of [3, 2, 1]) {
        if (i + n > words.length) continue
        const said = words.slice(i, i + n).join(' ')
        if (!/(?:iron|wood|hybrid|wedge|driver|putter|\d)$/.test(said)) continue
        const club = clubIn(plainWords(said), bag)
        const shot = club ? tracked.map((s) => s.club).lastIndexOf(club.name) : -1
        // "Right seven iron" is a seven iron with a word before it.
        if (shot < 0 || (n > 1 && clubIn(plainWords(words.slice(i + 1, i + n).join(' ')), bag)?.id === club?.id)) continue
        found.push({ cue: { is: 'club', shot }, from, to: from + said.length })
        taken = i + n
        return
      }
    })
  }
  return found
    .filter((f) => !ASIDE.test(t.slice(0, f.from).trim()) || (f.cue.is === 'next'))
    .sort((a, b) => a.from - b.from)
}

export function shotStory(text: string, bag: Club[] = [], tracked: Tracked[] = [], teeTracked = true): StoryPart[] {
  const raw = text.trim().split(/\s+/)
  const words = raw.map(clean)
  // Pieces between "and", "then", "but" and punctuation.
  const pieces: [number, number][] = []
  let start = 0
  for (let i = 1; i <= raw.length; i++) {
    if (i === raw.length || (JOIN.test(words[i]) && !JOIN.test(words[i - 1])) || /[,.;!]$/.test(raw[i - 1])) {
      if (i > start) pieces.push([start, i])
      start = i
    }
  }
  // Which tracked shot a name means. A drive nobody tracked moves the count along by one.
  const missed = teeTracked ? 0 : 1
  const latest = (ok: (s: Tracked, i: number) => boolean) => tracked.reduce((best, s, i) => (ok(s, i) ? i : best), -1)
  interface Open { from: number; to: number; cue?: Cue; n?: number }
  const parts: Open[] = []
  const place = (cue: Cue, prev: Open | undefined): number | undefined => {
    if (cue.is === 'nth') return cue.n
    if (cue.is === 'club') return cue.shot + 1 + missed
    if (cue.is === 'this') return tracked.length ? tracked.length + missed : undefined
    if (cue.is === 'next') return prev?.n !== undefined ? prev.n + 1 : undefined
    const at = cue.is === 'approach' ? latest((s, i) => !s.part && i + missed > 0) : cue.is === 'short' ? latest((s) => Boolean(s.part)) : -1
    return at >= 0 ? at + 1 + missed : undefined
  }
  const same = (a: Open, cue: Cue, n: number | undefined) => (n !== undefined && a.n !== undefined ? a.n === n : a.cue?.is === cue.is && a.n === n)
  const tagsOf = (from: number, to: number) => readSpoken(raw.slice(from, to).join(' ')).tags

  for (const [from, to] of pieces) {
    const t = words.slice(from, to).join(' ')
    const tokenAt = (c: number) => from + t.slice(0, c).split(' ').length - 1
    const cues = cuesIn(t, bag, tracked).filter((f) => f.cue.is !== 'both')
    // A club beside a shot's name only says what you hit.
    const named = cues.filter((c) => c.cue.is !== 'club')
    const use = named.length ? named : cues
    let open = parts.at(-1)
    if (!use.length) {
      const good = open?.cue && tagsOf(open.from, open.to).includes('good')
      const moved = THEN.test(t) || (good && isMishit({ tags: tagsOf(from, to) }))
      if (open?.cue && open.n !== undefined && open.cue.is !== 'putt' && moved) parts.push({ from, to, cue: { is: 'next' }, n: open.n + 1 })
      else if (open) open.to = to
      else parts.push({ from, to })
      continue
    }
    use.forEach((f, i) => {
      open = parts.at(-1)
      const n = place(f.cue, open)
      if (!open) {
        parts.push({ from, to, cue: f.cue, n })
        return
      }
      if (open.cue && same(open, f.cue, n)) {
        open.to = to
        return
      }
      if (i === 0) {
        // "It was a mess, and I sliced my drive" is all the drive. "Chunked it, but my drive was great" is two.
        const fresh = /^(?:(?:and|then|but|so) )*(?:on )?(?:(?:my|the) )?$/.test(t.slice(0, f.from))
        if (!open.cue && !(fresh && tagsOf(open.from, open.to).length)) Object.assign(open, { to, cue: f.cue, n })
        else {
          // "...and it kicked left, second shot I punched out": the ball is still the last shot's.
          const lead = LEAD.exec(t.slice(0, f.from))
          const cut = open.cue && /^(?:(?:and|then|but|so) )*(?:it|the ball|ball)\b/.test(t) ? tokenAt(lead ? lead.index : f.from) : from
          open.to = cut
          parts.push({ from: cut, to, cue: f.cue, n })
        }
        return
      }
      // No "and" between them: the words that lead into the name go with it, unless they finish the shot before.
      const lead = LEAD.exec(t.slice(0, f.from))
      let cut = tokenAt(lead ? Math.max(lead.index, use[i - 1].to + 1) : f.from)
      const before = words.slice(tokenAt(use[i - 1].to + 1), cut).join(' ').replace(FILLER, '').trim()
      const verb = new RegExp(`^(?:i |just )?(?:${STRUCK})$`)
      const lone = words.slice(cut, tokenAt(f.from)).filter((w) => !/^(?:my|the|a|that)$/.test(w)).join(' ')
      const told = tagsOf(open.from, cut).length > 0
      if (!before && !told && verb.test(lone)) cut += lone.split(' ').length
      if (/\b(?:was|got|were)$/.test(words.slice(open.from, cut).join(' ')) && lone) cut += lone.split(' ').length
      open.to = cut
      parts.push({ from: cut, to, cue: f.cue, n })
    })
  }

  const all = words.join(' ')
  // "Chunked both of them", with neither named.
  if (/\bboth\b/.test(all) && tracked.length >= 2 && parts.length === 1 && !parts[0].cue) {
    const tags = readSpoken(text).tags
    return [tracked.length - 2, tracked.length - 1].map((shot) => ({ words: text.trim(), tags, shot, kind: shot + missed ? 'approach' : 'tee', named: true }))
  }
  const out = parts.map((p): StoryPart & { bare: boolean } => {
    const said = raw.slice(p.from, p.to).join(' ')
    const t = words.slice(p.from, p.to).join(' ')
    let at = p.n !== undefined ? p.n - 1 - missed : undefined
    // A different club than the one tracked there: go by the club, or by neither.
    const club = p.cue && !HINDSIGHT.test(t) ? clubIn(plainWords(said), bag)?.name : undefined
    if (at !== undefined && tracked[at] && club && tracked[at].club !== club) at = tracked.map((s) => s.club).lastIndexOf(club)
    const shot = at !== undefined && at >= 0 && at < tracked.length ? at : undefined
    const kind: LogKind | undefined = p.cue?.is === 'putt' ? 'putt' : p.cue?.is === 'short' ? 'short' : p.n === 1 ? 'tee' : p.n !== undefined || p.cue?.is === 'approach' ? 'approach' : undefined
    const rest = cuesIn(t, bag, tracked).reduceRight((s, c) => s.slice(0, c.from) + s.slice(c.to), t).replace(FILLER, '').trim()
    return {
      words: said.replace(/^(?:(?:and|then|but|so)\s+)+/i, '').replace(/[\s,;]+$/, ''),
      tags: readSpoken(said).tags,
      ...(shot !== undefined ? { shot } : {}),
      ...(kind ? { kind } : {}),
      named: Boolean(p.cue),
      bare: !rest,
    }
  })
  // "I topped my drive and my second shot": the second name shares the first one's words.
  return out.map(({ bare, ...p }, i) => {
    const from = bare && !p.tags.length ? (out[i - 1] ?? out[i + 1]) : undefined
    return from?.named ? { ...p, tags: from.tags } : p
  })
}

/** It names more than one shot, or one that went badly: worth keeping as a note even with a score in it. */
export function tellsShots(text: string, bag: Club[] = [], tracked: Tracked[] = []): boolean {
  const named = shotStory(text, bag, tracked).filter((p) => p.named && p.kind !== 'putt')
  return named.length > 1 || named.some((p) => isMishit(p))
}
