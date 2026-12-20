/**
 * The Caddy Log: a quick note about what a shot really did, next to what the
 * caddy planned. "Planned the left side of the fairway, topped it 50 yards."
 * The caddy reads it back: your habits with each club, and what happened the
 * last time you played a hole.
 */

export type LogKind = 'tee' | 'approach' | 'short' | 'putt'

export type LogTag =
  | 'good'
  | 'topped'
  | 'fat'
  | 'thin'
  | 'shank'
  | 'skied'
  | 'left'
  | 'right'
  | 'short'
  | 'long'
  | 'water'
  | 'ob'
  | 'bunker'
  | 'trees'

export interface LogEntry {
  id: string
  roundId: string
  /** Hole in the round, counting from 1 (the same as a logged shot's hole). */
  hole: number
  at: number
  kind: LogKind
  club?: string
  /** What the caddy planned, as it read when the note was written. */
  plan?: string
  tags: LogTag[]
  /** How far it really went, in yards, when you say so. */
  yards?: number
  note?: string
  /** Spoken: a recording kept on this phone (the note holds what it heard). */
  voice?: boolean
  /** The GPS shot it's about, when there was one. */
  shotId?: string
  /** Which hole of which course, so "last time here" works whatever nines you play. */
  courseId?: string
  nine?: number
  holeNumber?: number
}

export const LOG_KINDS: [LogKind, string][] = [
  ['tee', 'Tee Shot'],
  ['approach', 'Approach'],
  ['short', 'Short Game'],
  ['putt', 'Putt'],
]

export const KIND_NAMES: Record<LogKind, string> = { tee: 'Tee shot', approach: 'Approach', short: 'Short game', putt: 'Putt' }

/** The tags in the order they're offered, by what they describe. */
export const TAG_GROUPS: { label: string; tags: LogTag[] }[] = [
  { label: 'Strike', tags: ['good', 'topped', 'fat', 'thin', 'shank', 'skied'] },
  { label: 'Went', tags: ['left', 'right', 'short', 'long'] },
  { label: 'Ended up', tags: ['water', 'ob', 'bunker', 'trees'] },
]

export const TAG_NAMES: Record<LogTag, string> = {
  good: 'Good Shot',
  topped: 'Topped',
  fat: 'Fat',
  thin: 'Thin',
  shank: 'Shank',
  skied: 'Skied',
  left: 'Left',
  right: 'Right',
  short: 'Short',
  long: 'Long',
  water: 'Water',
  ob: 'OB / Lost',
  bunker: 'Bunker',
  trees: 'Trees',
}

export const ALL_TAGS = Object.keys(TAG_NAMES) as LogTag[]

/** A bad strike: the shot says nothing about how far the club goes. */
export const MISHITS: LogTag[] = ['topped', 'fat', 'thin', 'shank', 'skied']
export const isMishit = (e: Pick<LogEntry, 'tags'>) => e.tags.some((t) => MISHITS.includes(t))

/** Notes this long are plenty: a sentence or two. */
export const MAX_NOTE = 500
export const MAX_PLAN = 160

/** "Topped, left · went 50 yd" */
export function whatHappened(e: LogEntry, fmt: (yards: number) => string = (y) => `${Math.round(y)} yd`): string {
  const tags = e.tags.map((t, i) => (i === 0 ? TAG_NAMES[t] : TAG_NAMES[t].toLowerCase()))
  const parts = [tags.join(', ')]
  if (e.yards !== undefined) parts.push(`went ${fmt(e.yards)}`)
  return parts.filter(Boolean).join(' · ')
}

/** "Tee shot, Driver" */
export function shotName(e: LogEntry): string {
  return e.club ? `${KIND_NAMES[e.kind]}, ${e.club}` : KIND_NAMES[e.kind]
}

const sameClub = (a: string | undefined, b: string) => Boolean(a) && a!.trim().toLowerCase() === b.trim().toLowerCase()

/** How many recent notes with one club the caddy looks at. */
export const CLUB_WINDOW = 10
/** Fewer notes than this with a club is not a habit. */
export const MIN_CLUB_NOTES = 3

export interface ClubLogRead {
  club: string
  count: number
  mishits: number
  /** The bad strike you log most with it. */
  topMishit?: LogTag
  good: number
  left: number
  right: number
  short: number
  long: number
  trouble: number
}

/** What your recent notes say about one club. */
export function clubLogRead(log: LogEntry[], club: string, window = CLUB_WINDOW): ClubLogRead {
  const mine = log
    .filter((e) => sameClub(e.club, club) && e.kind !== 'putt')
    .sort((a, b) => b.at - a.at)
    .slice(0, window)
  const n = (t: LogTag) => mine.filter((e) => e.tags.includes(t)).length
  const mishitCounts = MISHITS.map((t) => [t, n(t)] as const).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1])
  return {
    // As you wrote it, not as asked.
    club: mine[0]?.club ?? club,
    count: mine.length,
    mishits: mine.filter(isMishit).length,
    topMishit: mishitCounts[0]?.[0],
    good: n('good'),
    left: n('left'),
    right: n('right'),
    short: n('short'),
    long: n('long'),
    trouble: mine.filter((e) => e.tags.some((t) => t === 'water' || t === 'ob')).length,
  }
}

/**
 * The caddy's word on a club from your notes, or nothing when there's no
 * habit to speak of. One line, the most useful thing first.
 */
export function clubLogTip(r: ClubLogRead): string | undefined {
  if (r.count < MIN_CLUB_NOTES) return undefined
  const of = `of your last ${r.count} ${r.club} notes`
  if (r.mishits >= 3 && r.mishits / r.count >= 0.4) {
    const how = r.topMishit ? `, mostly ${TAG_NAMES[r.topMishit].toLowerCase()}` : ''
    return `${r.mishits} ${of} were mishits${how}. Make a smooth, balanced swing at about 80%.`
  }
  if (r.trouble >= 2 && r.trouble / r.count >= 0.3) {
    return `${r.trouble} ${of} ended in water or out of bounds. If there's trouble, pick the side or the club that takes it out of play.`
  }
  const side = r.left >= 3 && r.left >= 2 * r.right ? 'left' : r.right >= 3 && r.right >= 2 * r.left ? 'right' : undefined
  if (side) {
    const other = side === 'left' ? 'right' : 'left'
    return `Your notes say your ${r.club} goes ${side} (${r[side]} times, ${other} ${r[other]}). Give yourself room on the ${side}.`
  }
  if (r.short >= 3 && r.short >= 2 * r.long) return `${r.short} ${of} came up short. Take enough club.`
  if (r.good >= 3 && r.good / r.count >= 0.5) return `${r.good} ${of} were good shots. Trust it.`
  return undefined
}

/**
 * Your notes from the last round you logged on this hole, newest round first,
 * leaving out the round being played.
 */
export function lastTimeHere(
  log: LogEntry[],
  where: { courseId: string; nine: number; holeNumber: number },
  skipRound?: string,
): LogEntry[] {
  const here = log.filter(
    (e) => e.courseId === where.courseId && e.nine === where.nine && e.holeNumber === where.holeNumber && e.roundId !== skipRound,
  )
  if (!here.length) return []
  const newest = here.reduce((a, b) => (b.at > a.at ? b : a))
  return here.filter((e) => e.roundId === newest.roundId).sort((a, b) => a.at - b.at)
}

/** "Last time: tee shot, Driver: Topped · went 50 yd." for the caddy to say. */
export function lastTimeLine(entries: LogEntry[], fmt?: (yards: number) => string): string | undefined {
  if (!entries.length) return undefined
  const bits = entries.map((e) => {
    const what = whatHappened(e, fmt)
    const note = e.note ? `${what ? ' · ' : ''}\u201c${e.note}\u201d` : ''
    return `${shotName(e).replace(/^./, (c) => c.toLowerCase())}: ${what}${note}`
  })
  return `Last time here, ${bits.join('; ')}.`
}

export interface LogPatterns {
  notes: number
  rounds: number
  /** Tags you log most, most first. */
  top: { tag: LogTag; count: number }[]
  mishits: number
  /** The club with the most mishits, when it stands out. */
  worstClub?: { club: string; mishits: number; count: number }
  /** Club tips worth reading, one per club. */
  tips: string[]
}

/** What all your notes add up to, for the Caddy tab and "Ask your caddy". */
export function logPatterns(log: LogEntry[]): LogPatterns {
  const counts = new Map<LogTag, number>()
  for (const e of log) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  const top = [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || ALL_TAGS.indexOf(a.tag) - ALL_TAGS.indexOf(b.tag))
  const clubs = [...new Set(log.map((e) => e.club).filter((c): c is string => Boolean(c)))]
  const reads = clubs.map((c) => clubLogRead(log, c))
  const worst = reads.filter((r) => r.mishits >= 2).sort((a, b) => b.mishits / b.count - a.mishits / a.count || b.mishits - a.mishits)[0]
  return {
    notes: log.length,
    rounds: new Set(log.map((e) => e.roundId)).size,
    top,
    mishits: log.filter(isMishit).length,
    worstClub: worst ? { club: worst.club, mishits: worst.mishits, count: worst.count } : undefined,
    tips: reads.map(clubLogTip).filter((t): t is string => Boolean(t)),
  }
}

/** The kind of shot it most likely is: the first note on a hole is the tee shot. */
export function guessKind(onHole: LogEntry[], par: number, onTee: boolean, yards?: number): LogKind {
  if (onTee || (!onHole.length && yards === undefined)) return 'tee'
  if (yards !== undefined && yards <= 40) return 'short'
  if (!onHole.length) return 'tee'
  const last = onHole[onHole.length - 1]
  if (last.kind === 'putt' || last.kind === 'short') return 'putt'
  return par === 3 && last.kind === 'tee' ? 'short' : 'approach'
}

/** Words that mean each tag when you say them. Checked in this order. */
const SPOKEN: [LogTag, RegExp][] = [
  ['topped', /\b(top|topped|topping|tops|worm ?burner)\b/],
  ['fat', /\b(fat|chunk|chunked|chunky|heavy|duff|duffed)\b/],
  ['thin', /\b(thin|thinned|bladed|blade|skull|skulled)\b/],
  ['shank', /\b(shank|shanked|hosel)\b/],
  ['skied', /\b(sky|skied|skyed|popped up|pop up)\b/],
  ['left', /\b(left|pull|pulled|hook|hooked|yanked)\b/],
  ['right', /\b(right|push|pushed|slice|sliced|blocked)\b/],
  ['short', /\b(short)\b/],
  ['long', /\b(long|over the green|flew the green|through the green)\b/],
  ['water', /\b(water|wet|lake|pond|creek|splash)\b/],
  ['ob', /\b(out of bounds|o\.? ?b|lost)\b/],
  ['bunker', /\b(bunker|sand|trap)\b/],
  ['trees', /\b(tree|trees|woods|pine|pines)\b/],
  ['good', /\b(good|great|pure|pured|perfect|nice|flush|solid|striped|stuck it)\b/],
]

/**
 * What a spoken note says, as tags the caddy can learn from: "pulled it
 * left into the bunker, about 140" reads as left, bunker, 140 yards.
 * "Not left" and "didn't top it" don't count.
 */
export function readSpoken(text: string): { tags: LogTag[]; yards?: number } {
  const t = ` ${text.toLowerCase().replace(/[’']/g, '')} `
  const negated = (m: RegExpExecArray) => /\b(not|no|didnt|wasnt|never|without)\s+(\w+\s+)?$/.test(t.slice(Math.max(0, m.index - 18), m.index))
  const tags: LogTag[] = []
  for (const [tag, re] of SPOKEN) {
    const g = new RegExp(re.source, 'g')
    let m: RegExpExecArray | null
    while ((m = g.exec(t))) {
      if (!negated(m)) {
        tags.push(tag)
        break
      }
    }
  }
  // "Lost" on a putt or "left" as in "had 100 left" aren't directions.
  const out = tags.filter((x) => !(x === 'left' && /\b\d+\s*(yards?|yds?)?\s+left\b/.test(t)))
  // A mishit isn't a good shot, and one side wins.
  const bad = out.some((x) => MISHITS.includes(x))
  const final = out.filter((x) => !(bad && x === 'good'))
  if (final.includes('left') && final.includes('right')) final.splice(final.indexOf('right'), 1)
  if (final.includes('short') && final.includes('long')) final.splice(final.indexOf('long'), 1)
  const y = /\b(?:went|carried|flew|hit it|about|only|maybe|like)?\s*(\d{2,3})\s*(?:yards?|yds?|out)\b/.exec(t) ?? /\b(?:went|carried|flew)\s+(?:about\s+)?(\d{2,3})\b/.exec(t)
  const yards = y ? Number(y[1]) : undefined
  return { tags: final, ...(yards !== undefined && yards > 0 && yards <= 500 ? { yards } : {}) }
}
