import { isMishit, readSpoken } from './caddyLog'
import type { LogTag } from './caddyLog'
import { matchClub } from './learning'
import { FIRST_PUTT_BUCKETS } from './strokesGained'
import { shotStory } from './shotStory'
import type { BallLie, Club, HoleScore, Stance } from './types'

/**
 * What you tell the caddy, typed or spoken: a score, a club, a lie or a note.
 * It only reads what you said. Anything it isn't sure of is left out or asked
 * about, and nothing is saved until you confirm it.
 */

export type Told =
  | {
    kind: 'score'
    hole?: number
    score: HoleScore
    /** Things you said that need a look. */
    check: string[]
    /** Penalties to add to what's there (or take off), rather than set. */
    addPenalties?: number
    /** Changes a score you gave before: the one just said, or your last hole. */
    fixes?: 'that' | 'last'
  }
  | { kind: 'club'; club: Club }
  /** More than one when you didn't say which: "I'm in the rough". */
  | { kind: 'lie'; lies: BallLie[]; stance?: Stance }
  | { kind: 'note'; note: string; tags: LogTag[]; yards?: number; mishit: boolean; /** A punch, a chip, a half swing: on purpose, but not a full distance. */ part?: boolean }

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const ones = ONES.slice(1, 10).join('|')
const tens = TENS.join('|')
const value = (w: string) => (ONES.includes(w) ? ONES.indexOf(w) : (TENS.indexOf(w) + 2) * 10)

/** Lower case, no punctuation, and number words as digits: "one fifty five" is 155, "two putts" is 2 putts. */
export function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2019']/g, '')
    .replace(/(\d)\s*°/g, '$1 degree')
    .replace(/[^a-z0-9.%]+/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    // What speech recognition writes for "putts" after a number: "two pots", "to puts", "one pot".
    .replace(new RegExp(`\\b(\\d{1,2}|to|too|for|won|${ONES.slice(1, 11).join('|')}) (?:puts|pots|putz|butts|parts|pats|pits|punts|pups)\\b`, 'g'), '$1 putts')
    .replace(new RegExp(`\\b(\\d{1,2}|${ONES.slice(1, 11).join('|')}) (?:put|pot|butt|pat|punt|pup)\\b(?! (?:me|it|that|in|on|down)\\b)`, 'g'), '$1 putt')
    // "5 with 2 putts" heard as "fine with 2 putts", "five width", "$5 with".
    .replace(/^(?:fine|find|fire) (?=(?:with|width|and) \S+ putts?\b)/, '5 ')
    .replace(/^(?:for|fore) (?=(?:with|width|and) \S+ putts?\b)/, '4 ')
    .replace(/\b(?:bogie|bogy|boogie)\b/g, 'bogey')
    .replace(/\b(?:birdy|bertie)\b/g, 'birdie')
    // "One fifty", "a hundred and forty", "ninety five".
    .replace(new RegExp(`\\b(?:(one|two|three|a) (?:hundred(?: and)? )?)(${tens})(?: (${ones}))?\\b`, 'g'), (_m, h: string, t: string, o?: string) => String((h === 'a' ? 1 : value(h)) * 100 + value(t) + (o ? value(o) : 0)))
    .replace(new RegExp(`\\b(${tens})(?: (${ones}))?\\b`, 'g'), (_m, t: string, o?: string) => String(value(t) + (o ? value(o) : 0)))
    .replace(/\b(?:one|a) hundred\b/g, '100')
    .replace(/\btwo hundred\b/g, '200')
    // "That one" isn't a number; "one putt" and "a one" are.
    .replace(/\bone(?= (?:putt|penalt|over|under))|(?<=\b(?:made|got|had|hole) (?:a )?)one\b/g, '1')
    .replace(new RegExp(`\\b(${ONES.filter((w) => w !== 'one').join('|')})\\b`, 'g'), (w) => String(value(w)))
    // What speech recognition hears for "two putts" and "four putts".
    .replace(/\b(?:to|too) (?=putts\b)/g, '2 ')
    .replace(/\bfor (?=putt(?:s|ed)\b)/g, '4 ')
    .replace(/\bwon (?=putt)/g, '1 ')
    // "Four, one putt" and "add one penalty stroke", as the phone's own engine hears them.
    .replace(/^for (?=(?:1|one) putt\b)/, '4 ')
    .replace(/^(?:and|at|have) (?=(?:1|a|an|another|2) penalt(?:y|ies)\b)/, 'add ')
    // "Six with two putts" and "oh, I meant", as it has misheard them.
    .replace(/^(?:shanked|shank|sex|sick) (?=with \S+ putts?\b)/, '6 ')
    .replace(/^do (?=i (?:meant|made)\b)/, 'oh ')
    .replace(/\bshould i (?:it|good|kit)\b/g, 'should i hit')
    .replace(/\bshould i used\b/g, 'should i use')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Words heard so far: the part the phone has moved on from, and the part it's still working on. */
export interface Heard { before: string; now: string }

/**
 * After a short pause an iPhone can start its text over: "five with two
 * putts", then just "and one penalty". The first part is kept. A correction
 * to the same words ("five width" to "five with two") replaces them.
 */
export function stitch(h: Heard, next: string): Heard {
  const words = (t: string) => plainWords(t).split(' ').filter(Boolean)
  const was = words(h.now)
  const is = words(next)
  if (!is.length) return h
  // The whole sentence came back in the end.
  const first = words(h.before)
  if (first.length && is.length >= first.length && first.filter((w) => is.includes(w)).length >= first.length * 0.75) return { before: '', now: next }
  const over = was.length >= 2 && is.length <= was.length / 2 && !was.includes(is[0])
  return over ? { before: `${h.before} ${h.now}`.trim(), now: next } : { before: h.before, now: next }
}

/** A club from your bag named in the words: "7 iron", "my driver", "sand wedge", "PW". */
export function clubIn(text: string, all: Club[]): Club | undefined {
  const q = text.toLowerCase()
  const bag = all.filter((c) => c.enabled)
  const phrases = [
    ...[...q.matchAll(/\b(\d{1,2})\s*-?\s*(iron|i|wood|w|hybrid|h)\b/g)].map((m) => `${m[1]} ${m[2]}`),
    ...[...q.matchAll(/\b(\d{2})\s*(?:°|deg|degree)?\s*wedge\b/g)].map((m) => `${m[1]}° wedge`),
    ...['driver', 'hybrid', 'pitching wedge', 'gap wedge', 'sand wedge', 'lob wedge', 'pw', 'gw', 'sw', 'lw', 'aw'].filter((w) => new RegExp(`\\b${w}\\b`).test(q)),
  ]
  for (const p of phrases) {
    const c = matchClub(p, bag)
    if (c) return c
  }
  // A club with a name of your own, like "Hybrid 22".
  return bag.find((c) => c.name.length > 2 && q.includes(c.name.toLowerCase()))
}

/** The lies the words could mean, the likelier first. None when no lie is named. */
export function liesIn(words: string): BallLie[] {
  if (/\b(?:deep|thick|heavy|long|tall|gnarly|nasty) (?:rough|grass|stuff)\b/.test(words)) return ['deepRough']
  if (/\b(?:light|short) rough\b|\bfirst cut\b/.test(words)) return ['lightRough']
  if (/\bfairway (?:bunker|sand|trap)\b/.test(words)) return ['fairwayBunker']
  if (/\bgreenside (?:bunker|sand|trap)\b/.test(words)) return ['greensideBunker']
  if (/\brough\b/.test(words)) return ['lightRough', 'deepRough']
  if (/\b(?:bunker|sand(?! wedge)|sand trap|trap)\b/.test(words)) return ['greensideBunker', 'fairwayBunker']
  if (/\b(?:trees?|woods|recovery|blocked|no shot|in trouble)\b/.test(words)) return ['recovery']
  if (/\b(?:on|in) the fairway\b|\bfairway lie\b/.test(words)) return ['fairway']
  if (/\bon the tee\b|\btee box\b|\bteed up\b/.test(words)) return ['tee']
  return []
}

export function stanceIn(words: string): Stance | undefined {
  if (/\babove my feet\b|\bball above\b/.test(words)) return 'above'
  if (/\bbelow my feet\b|\bball below\b/.test(words)) return 'below'
  if (/\buphill (?:lie|stance)\b/.test(words)) return 'up'
  if (/\bdownhill (?:lie|stance)\b/.test(words)) return 'down'
  return undefined
}

const QUESTION = /^(?:what|whats|how|hows|should|shall|which|where|wheres|when|why|who|can|could|do|does|did|is|are|am|will|would|if|tell me|show me)\b/
/** Asking, wherever it comes in the sentence: "so what do I hit", "I want to know how far it is". */
const ASKS = /\b(?:how (?:far|much|many|do|does|did|should|would|am|is|are|have|long)|what (?:club|should|do|does|did|if|is|are|am|would)|whats|wheres|which (?:club|one|way)|(?:should|can|could|do|did|am|have|would|will|shall) i|is (?:it|there)|are there|want to know|need to know|wonder(?:ing)?|(?:tell|help|show|remind) me)\b/
/** Hindsight has the words of a question but isn't one: "I should have hit more club". */
const asksIn = (t: string) => (QUESTION.test(t) && !/^(?:should|could|would) have\b/.test(t)) || ASKS.test(t)

/** Worded as a question. */
export const isAsking = (text: string) => /\?\s*$/.test(text) || asksIn(plainWords(text))

/** A topic to look up, said without a question word: "yardage to the pin", "best club from here", "150 to the front". */
const LOOK_UP = /^(?:(?:the|my|a|give me|get me|need|i need) )*(?:yard(?:s|age)|distances?|clubs?|best|safest|safe|plan|hazards?|trouble|handicap|average|goal|score|stats|practice|warm|pre shot|routine|wind (?:speed|direction)|break|breaking|lay ?up (?:yardage|spot|distance)|undo)\b|\b(?:yardage|distance) (?:to|from)\b|\bclub (?:for|from|to)\b|^\d{1,3}(?: yards?| yds?)? (?:to|into|from|out|over|with)\b/
/** Something that already happened, or how it felt. */
const HAPPENED = /\b(?:was|were|wasnt|felt|went|came|got|took|caught|hit|had|used|made|left|lost|landed|rolled|bounced|kicked|ended|finished|flew|drifted|faded|drew|leaked|carried|stopped|plugged|looked|lifted|swung|rushed|decelerated|punched|chipped|pitched|putted|laid|lipped|holed|smoked|crushed|killed|striped|flushed|pured|nailed|nuked|stuck|pulled|pushed|sliced|hooked|topped|chunked|thinned|bladed|skulled|duffed|shanked|missed|clipped|hacked|blasted|splashed|should have|shouldve|didnt|couldnt)\b/

/**
 * Telling, not asking. Halfway through a round, a sentence about a shot is
 * far likelier a note than a question, and a note taken for a question is
 * one you have to say twice.
 */
export function isTelling(text: string): boolean {
  const t = plainWords(text)
  if (!t || asksIn(t) || /\?\s*$/.test(text)) return false
  const n = t.split(' ').length
  return n >= 3 && (HAPPENED.test(t) || (n >= 4 && !LOOK_UP.test(t)))
}

/** The words kept as a note, with what they say about the shot. */
export function noteTold(text: string): Extract<Told, { kind: 'note' }> {
  const t = plainWords(text)
  const read = readSpoken(text)
  return { kind: 'note', note: text.trim().replace(/^./, (c) => c.toUpperCase()), tags: read.tags, ...(read.yards !== undefined ? { yards: read.yards } : {}), mishit: isMishit(read), ...(PART.test(t) && !isMishit(read) ? { part: true } : {}) }
}

/** Things that make the number before them something other than a score. */
const NOT_SCORE = '(?!\\s*(?:\\d(?! ?putt)|yards?|yds?|yd|y\\b|m\\b|meters?|feet|foot|ft|footer|iron|i\\b|wood|w\\b|hybrid|h\\b|putt|penalt|left|out\\b|to go|percent|%|degree|wedge|mph|strokes? (?:behind|ahead|back)|times?|good|bad))'
const NAMED: [RegExp, number][] = [
  [/\balbatross\b/, -3],
  [/\beagle\b/, -2],
  [/\bbirdied?\b/, -1],
  [/\bquad(?:ruple)?(?: bogey)?\b/, 4],
  [/\btriple(?: bogey)?\b/, 3],
  [/\bdouble(?: bogey(?:ed)?)?\b(?! check)/, 2],
  [/\bbogey(?:ed)?\b/, 1],
  [/(?<!\bnet )\bpar(?:red)?\b(?! \d)/, 0],
]
const VERB = '(?:made|make|got|had|shot|scored|score (?:is|was|of)|my score is|took|carded|put me down for|mark me down for|put down|mark down|give me|call it|thats|that was|it was)'

/** How a correction starts: "oh, I meant to say", "no wait", "sorry". */
const OOPS = '(?:(?:no|wait|sorry|oops|whoops|actually|my bad|i mean(?:t)?(?: to)?(?: say)?|i should have said|i said)\\s+)'
/** "Oh" alone is only a filler: "oh, I made a six" is a new score. */
const OH = '(?:oh\\s+)*'
/** "Make that a six", "change it to a par", "no, it was a five": a fix to a score you already gave. */
const FIX_THAT = new RegExp(`^${OH}(?:${OOPS}${OH})*(?:(?:make|change|set|switch|correct) (?:that|it|this|my score|the score|this hole)(?: one)?(?: to| into)?|(?:that|it) should (?:be|have been)|should (?:be|have been))\\b`)
const FIX_WORD = new RegExp(`^${OH}(?:${OOPS}${OH})+(?=(?:it was|that was|i (?:got|had|made|took|actually)|an? |\\d|par\\b|bogey|double|triple|birdie|eagle))`)
const FIX_LAST = /\b(?:my|the) (?:last|previous) hole\b(?: score)?/
const FIX_HOLE = /^(?:(?:no|oh|wait|sorry|actually)\s+)*(?:make|change|set|switch|correct) (?:hole|number) \d{1,2}\b/

/** What a sentence is fixing, and the sentence as a plain score: "change my last hole to a par" is "i made a par". */
function fixIn(t: string): { fixes?: 'that' | 'last'; words: string } {
  const made = (rest: string) => `i made ${rest.replace(/^\s*(?:to|into|was|is|as|should be|should have been|be)?\s*/, '').replace(/^(?:it |that )?(?:was|is|i got|i had|i made|i took|i actually got|i actually had)\s+/, '').replace(/\b(?:instead|please|not an? .*)$/, '').trim()}`
  const last = FIX_LAST.exec(t)
  if (last && !/\bhow\b/.test(t)) return { fixes: 'last', words: made(t.slice(last.index + last[0].length) || t.slice(0, last.index).replace(/^(?:i )?(?:made|got|had|took)\s+/, '').replace(/\b(?:on|for)\s*$/, '')) }
  const that = FIX_THAT.exec(t) ?? FIX_WORD.exec(t)
  if (that) return { fixes: 'that', words: made(t.slice(that[0].length)) }
  const hole = FIX_HOLE.exec(t)
  // The hole's number stays in, so the usual reading finds it.
  if (hole) return { words: `${/(?:hole|number) \d{1,2}$/.exec(hole[0])![0].replace(/^/, 'on ')} ${made(t.slice(hole[0].length))}` }
  return { words: t }
}

/** "Add one penalty stroke", "take off a penalty", or just "one penalty stroke". */
function penaltyChange(t: string): number | undefined {
  const m = /^(?:(?:please|also|oh)\s+)*(?:(add|plus|and|with|another|put on|give me|take off|take away|remove|minus|subtract)\s+)?(?:(\d{1,2}|a|an|one|another)\s+)?(?:more\s+)?(?:penalt(?:y|ies)(?: strokes?| shots?)?|stroke penalty)(?: (?:to|on|for|from) (?:that|this|it|my score|that hole|this hole|that one))?$/.exec(t)
  if (!m || (!m[1] && !m[2])) return undefined
  const n = Math.min(10, /^\d/.test(m[2] ?? '') ? Number(m[2]) : 1)
  return /^(?:take|remove|minus|subtract)/.test(m[1] ?? '') ? -n : n
}

function scoreTold(t: string, par: number | undefined): Extract<Told, { kind: 'score' }> | undefined {
  const score: HoleScore = {}
  const check: string[] = []
  let words = t
  // "On hole 4": taken out first, so the 4 isn't read as the score.
  const at = /\b(?:on|for|at)? ?(?:hole|number) (\d{1,2})\b/.exec(words) ?? /\b(?:on|for|at) the (\d{1,2})(?:st|nd|rd|th)\b/.exec(words)
  const hole = at ? Number(at[1]) : undefined
  if (at) words = words.replace(at[0], ' ').replace(/\s+/g, ' ').trim()

  const putts = /\b(\d{1,2}) ?putt(?:s|ed)?\b/.exec(words)
  if (putts) score.putts = Number(putts[1])
  else if (/\bno putts\b|\bchipped in\b|\bchip in\b|\bholed out\b/.test(words)) score.putts = 0

  const said = new RegExp(`\\b${VERB} (?:a |an |me |myself )?(?:(?:double |triple |quadruple )?(?:bogey|birdie) )?(\\d{1,2})\\b${NOT_SCORE}`).exec(words) ?? (putts ? new RegExp(`^(?:a |an )?(\\d{1,2})\\b${NOT_SCORE}`).exec(words) : null)
    // However it began: "I that a five with two putts".
    ?? /\b(\d{1,2}) (?:with|and) \d{1,2} ?putts?\b/.exec(words)
  const named = NAMED.find(([re]) => re.test(words))
  const nameCounts = named && (new RegExp(`\\b${VERB} (?:a |an |my )?(?:easy |solid |tap in )?(?:${named[0].source})`).test(words) || new RegExp(`^(?:a |an |i )?(?:${named[0].source})`).test(words) || putts)
  if (/\bhole in one\b|\bmade an ace\b|\baced\b/.test(words)) Object.assign(score, { strokes: 1, putts: 0 })
  else if (said) score.strokes = Number(said[1])
  else if (nameCounts && par !== undefined) score.strokes = par + named[1]
  if (said && named && par !== undefined && Number(said[1]) !== par + named[1]) check.push(`You said ${said[1]}, but the name you gave it is a ${par + named[1]} on this par ${par}. Check the score.`)
  if (score.strokes !== undefined && (score.strokes < 1 || score.strokes > 20)) {
    delete score.strokes
    check.push('That score didn\u2019t sound right, so it\u2019s left out.')
  }
  if (score.putts !== undefined && score.strokes !== undefined && score.putts >= score.strokes) {
    delete score.putts
    check.push('That\u2019s as many putts as strokes, so the putts are left out. Tap them in if I misheard.')
  }
  if (score.putts !== undefined && score.putts > 10) delete score.putts

  const missedFw = /\b(?:missed|miss|didnt hit|off) (?:the |my )?fairway(?: (?:to the |on the |just |a little )?(left|right))?|\bmissed (?:it )?(?:to the )?(left|right) off the tee|\bfairway (left|right)\b/.exec(words)
  if (par === undefined || par > 3) {
    if (missedFw) {
      const side = missedFw[1] ?? missedFw[2] ?? missedFw[3]
      if (side) score.fairway = side as 'left' | 'right'
      else check.push('Which side did you miss the fairway? Tap Left or Right.')
    } else if (/\b(?:hit|found|split|in|down) (?:the )?(?:middle of the )?fairways?\b/.test(words)) score.fairway = 'hit'
  }
  const missedGr = /\b(?:missed|miss) (?:the )?green (?:just )?(short|long)\b|\b(short|long) of the green\b/.exec(words)
  if (noChanceAtGreen(words, score)) score.green = 'noChance'
  else if (missedGr) score.green = (missedGr[1] ?? missedGr[2]) as 'short' | 'long'
  else if (/\bin regulation\b|\bgir\b/.test(words) && !/\b(?:missed|not|didnt)\b[^.]*\b(?:regulation|gir)\b/.test(words)) score.green = 'hit'
  const pen = /\b(?:(\d{1,2})|a|an) penalt(?:y|ies)\b/.exec(words)
  if (pen) score.penalties = Math.min(10, Number(pen[1] ?? 1))
  if (!score.penalties) delete score.penalties
  const first = /\bfirst putt (?:was |from |of |about |maybe )*(\d{1,3}) ?(?:feet|foot|footer|ft)\b/.exec(words) ?? /\b(\d{1,3}) ?(?:feet|foot|ft) (?:for |on )?(?:my |the )?first putt\b/.exec(words)
  if (first) {
    const ft = Number(first[1])
    // The card keeps a range, not the exact number.
    score.firstPutt = ft < 3 ? 2 : ft <= 6 ? 5 : ft <= 10 ? 8 : ft <= 20 ? 15 : ft <= 40 ? 30 : FIRST_PUTT_BUCKETS[FIRST_PUTT_BUCKETS.length - 1].feet
  }
  if (/\bup and down\b/.test(words)) score.upDown = !/\b(?:no|not|didnt|missed|failed)\b[^.]*\bup and down\b/.test(words)
  if (!Object.keys(score).length) return undefined
  return { kind: 'score', ...(hole ? { hole } : {}), score, check }
}

/**
 * "No chance at the green in regulation". Without "in regulation" it only
 * counts beside a score or on its own: in the middle of a story ("no chance at
 * the green, so I punched out") it belongs in the note.
 */
function noChanceAtGreen(words: string, score: HoleScore): boolean {
  if (/\b(?:no|never had a|didnt have a|without a) (?:real )?(?:chance|shot|look)\b.*\b(?:regulation|gir)\b/.test(words)) return true
  if (/\b(?:couldnt|could not) (?:reach|hit|get to|get on|make) (?:the |that )?(?:green )?(?:in regulation|gir)\b/.test(words)) return true
  const phrase = '(?:no|never had a|didnt have a) (?:real )?chance (?:at|to (?:hit|reach)|of (?:hitting|reaching)|for) (?:the |that )?green'
  const counted = score.strokes !== undefined || score.putts !== undefined
  return new RegExp(counted ? `\\b${phrase}\\b` : `^(?:i )?(?:had )?${phrase}$`).test(words)
}

const SHOT = '(?:drive|shot|swing|chip|pitch|putt|approach|lay ?up|punch(?: out| shot)?|stinger|flop|bump and run|knock ?down|recovery|iron|wood|hybrid|wedge|driver|one)'
/** "That was a good drive", "great shot", "it was a punch shot". */
const SHOT_TALK = new RegExp(`^(?:(?:that|this|it) (?:was|is) |thats |i (?:just )?(?:hit|had) |hit |my )?(?:(?:a|an|my|the|just|really|pretty|very|so|such) )*(?:(?:good|great|nice|solid|perfect|pure|decent|beautiful|bad|poor|terrible|awful|ugly|horrible|lucky|unlucky|low|high|little|clean) )*(?:\\d{1,2} |tee |sand |bunker |pitching |gap |lob |recovery |approach |practice )?${SHOT}(?: (?:was|felt|is) (?:good|great|nice|solid|perfect|pure|bad|terrible|awful|poor|decent))?$`)
/** Swings that were never meant to be full ones, so their distance says nothing about the club. */
const PART = /\b(?:punch(?:ed)?|knock ?down|stinger|recovery|half swing|(?:three|3) quarters?|bump and run|flop|chip(?:ped)?|pitched|choked? down|laid up|lay ?up)\b/

/** Reads a statement. Nothing for a question, or for words it can't place. */
export function readTold(text: string, p: {
  bag: Club[]
  /** Par of a hole of the round; of the one you're on when no hole was named. */
  par?: (hole: number | undefined) => number | undefined
  /** Which hole "that" and "my last hole" mean right now. */
  that?: number
  last?: number
}): Told | undefined {
  const t = plainWords(text)
    .replace(/^(?:hey |ok |okay )?(?:caddy|caddie) /, '')
    .replace(/^(?:please )?(?:can|could|will) you (?:please )?(?=(?:put|mark|give|save|enter|add|log|note|record|use|select|switch)\b)/, '')
    .replace(/^(?:please|so|um|uh|well|and|yeah) /, '')
  if (!t || asksIn(t) || /\?\s*$/.test(text)) return undefined

  const asNote = /^(?:(?:make|add|take) a |add to (?:my |the )?)?(?:note|caddy log|log)(?: this| it| that)?(?: that)? (.+)$/.exec(t)
  if (asNote) return noteTold(text.trim().replace(/^.*?\b(?:note|log)\b(?:\s+(?:this|it|that))*[\s:,.-]*/i, ''))

  const pens = penaltyChange(t)
  if (pens !== undefined) return { kind: 'score', score: {}, check: [], addPenalties: pens, ...(p.that ? { hole: p.that } : {}) }
  const fix = fixIn(t)
  const holeAt = /\bhole (\d{1,2})\b/.exec(fix.words)
  const about = holeAt ? Number(holeAt[1]) : fix.fixes === 'last' ? p.last : fix.fixes ? p.that : undefined
  const score = scoreTold(fix.words, p.par?.(about))
  if (score && fix.fixes && !score.hole && about) score.hole = about
  if (score && fix.fixes) {
    if (Object.keys(score.score).length) return { ...score, fixes: fix.fixes }
  } else if (score && (score.score.strokes !== undefined || score.score.putts !== undefined || score.score.penalties)) return score
  // "Sliced my drive, then chunked my second": a round being told, whatever else is in it.
  if (shotStory(text, p.bag).filter((x) => x.named).length > 1) return noteTold(text)

  const moved = /\b(?:went|hit|pulled|pushed|sliced|hooked|flew|landed|rolled|into|chunked|topped|thinned|shanked|duffed|bladed|missed|punched|hacked|blasted|splashed|smoked|left it|got out|came out|laid up)\b/.test(t)
  const lies = liesIn(t)
  const stance = stanceIn(t)
  const club = clubIn(t, p.bag)
  // "Driver in the fairway" is where it went, not where the next one is.
  const result = club && /\b(?:in|on|into) the\b/.test(t) && !/\b(?:im|i am|its|it is|balls?|sitting|lying|laying|lie|stuck|from|off|ive got|i have)\b/.test(t)
  if (!moved && !result && (lies.length || stance) && (/\b(?:im|i am|its|it is|balls?|sitting|lying|laying|lie|stuck|ive got|i have|from)\b/.test(t) || t.split(' ').length <= 4)) return { kind: 'lie', lies, ...(stance ? { stance } : {}) }

  const read = readSpoken(text)
  // "Hit driver down the middle" tells you where it went; "hit driver" only picks it.
  const wentOn = /^(?:just )?hit\b.*\b(?:iron|wood|hybrid|wedge|driver|putter|i|w|h)\b (?!(?:here|now|from here|instead|please|off the tee|for this|this time)\b)/.test(t)
  if (
    club && !wentOn && !read.tags.length && !/\b(?:feet|green|yards?|pin)\b/.test(t) && t.split(' ').length <= 9 &&
    /^(?:(?:ill|im|lets|let me|gonna|going to|i will|i want|i want to|want to|i think|i|to|just) )*(?:use|using|hit|hitting|take|taking|go with|going with|grab|select|pick|choose|switch to|switching to|change to|give me|play|playing)\b/.test(t)
  ) return { kind: 'club', club }

  if (score && !result) return score
  // A habit is something to ask about, not a note on one shot.
  if (/\b(?:keep|always|usually|never|often)\b/.test(t)) return undefined
  if (read.tags.some((x) => x !== 'good') && !LOOK_UP.test(t)) return noteTold(text)
  if ((moved && (club || read.tags.length)) || result || SHOT_TALK.test(t) || isTelling(text)) return noteTold(text)
  return undefined
}

/** "Yes" or "no" to the card on screen. */
export function yesNo(text: string): boolean | undefined {
  const t = plainWords(text)
  if (/^(?:yes|yeah|yep|yup|correct|right|thats right|save|save it|save that|ok|okay|sounds good|do it|confirm)(?: please)?$/.test(t)) return true
  if (/^(?:no|nope|no thanks|no thank you|dont save it|cancel|dont save|never mind|nevermind|wrong|thats wrong|stop)$/.test(t)) return false
  return undefined
}

/** "Undo that", "take it back". */
export const wantsUndo = (text: string): boolean =>
  /^(?:undo(?: (?:that|it|this|the last one|(?:that |the |my )?last (?:one|score|note)))?|take (?:that|it) back|scratch that|delete (?:that|the last one))(?: please)?$/.test(plainWords(text))

/**
 * Which holes "that" and "my last hole" mean, counting from 1. `or` is set
 * when it could fairly be either, so the card can ask.
 */
export function holesMeant(scores: HoleScore[], current: number, justSaved?: number): { that: number; last: number; or?: number } {
  const done = (h: number) => h >= 1 && scores[h - 1]?.strokes !== undefined
  let before = current - 1
  while (before >= 1 && !done(before)) before--
  const that = justSaved ?? (done(current) || !before ? current : before)
  // Scored the hole you're standing on: "my last hole" may be that one.
  if (done(current)) return before ? { that, last: current, or: before } : { that, last: current }
  return { that, last: before || current }
}

/** What the card should say once this is added to it. Strokes follow a penalty, since it is one. */
export function mergeTold(before: HoleScore, t: Extract<Told, { kind: 'score' }>): { score: HoleScore; check: string[] } {
  const score = { ...before, ...t.score }
  const check: string[] = []
  if (t.addPenalties) {
    const was = before.penalties ?? 0
    const now = Math.min(10, Math.max(0, was + t.addPenalties))
    const by = now - was
    if (now) score.penalties = now
    else delete score.penalties
    if (!by) check.push('There\u2019s no penalty on this hole to take off.')
    else if (before.strokes !== undefined) {
      score.strokes = Math.max(1, before.strokes + by)
      check.push(`That makes your ${before.strokes} a ${score.strokes}. If the ${before.strokes} already counted it, change the score back.`)
    }
  }
  if (score.strokes !== undefined && score.putts !== undefined && score.putts >= score.strokes && t.score.putts === undefined) {
    delete score.putts
    check.push('The old putts don\u2019t fit this score, so they\u2019re left out.')
  }
  return { score, check }
}
