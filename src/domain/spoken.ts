import { isMishit, readSpoken } from './caddyLog'
import type { LogTag } from './caddyLog'
import { matchClub } from './learning'
import { FIRST_PUTT_BUCKETS } from './strokesGained'
import type { BallLie, Club, HoleScore, Stance } from './types'

/**
 * What you tell the caddy, typed or spoken: a score, a club, a lie or a note.
 * It only reads what you said. Anything it isn't sure of is left out or asked
 * about, and nothing is saved until you confirm it.
 */

export type Told =
  | { kind: 'score'; hole?: number; score: HoleScore; /** Things you said that need a look. */ check: string[] }
  | { kind: 'club'; club: Club }
  /** More than one when you didn't say which: "I'm in the rough". */
  | { kind: 'lie'; lies: BallLie[]; stance?: Stance }
  | { kind: 'note'; note: string; tags: LogTag[]; yards?: number; mishit: boolean }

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
  if (missedGr) score.green = (missedGr[1] ?? missedGr[2]) as 'short' | 'long'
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

/** Reads a statement. Nothing for a question, or for words it can't place. */
export function readTold(text: string, p: { bag: Club[]; par?: (hole: number | undefined) => number | undefined }): Told | undefined {
  const t = plainWords(text)
    .replace(/^(?:hey |ok |okay )?(?:caddy|caddie) /, '')
    .replace(/^(?:please )?(?:can|could|will) you (?:please )?(?=(?:put|mark|give|save|enter|add|log|note|record|use|select|switch)\b)/, '')
    .replace(/^(?:please|so|um|uh|well|and|yeah) /, '')
  if (!t || QUESTION.test(t) || /\?\s*$/.test(text)) return undefined

  const asNote = /^(?:(?:make|add|take) a |add to (?:my |the )?)?(?:note|caddy log|log)(?: this| it| that)?(?: that)? (.+)$/.exec(t)
  const noteOf = (): Told => {
    const read = readSpoken(asNote ? asNote[1] : text)
    const own = asNote ? text.trim().replace(/^.*?\b(?:note|log)\b(?:\s+(?:this|it|that))*[\s:,.-]*/i, '') : text.trim()
    return { kind: 'note', note: own.replace(/^./, (c) => c.toUpperCase()), tags: read.tags, ...(read.yards !== undefined ? { yards: read.yards } : {}), mishit: isMishit(read) }
  }
  if (asNote) return noteOf()

  const holeAt = /\bhole (\d{1,2})\b/.exec(t)
  const score = scoreTold(t, p.par?.(holeAt ? Number(holeAt[1]) : undefined))
  if (score && (score.score.strokes !== undefined || score.score.putts !== undefined)) return score

  const moved = /\b(?:went|hit|pulled|pushed|sliced|hooked|flew|landed|rolled|into|chunked|topped|thinned|shanked|duffed|bladed|missed)\b/.test(t)
  const lies = liesIn(t)
  const stance = stanceIn(t)
  if (!moved && (lies.length || stance) && (/\b(?:im|i am|its|it is|balls?|sitting|lying|laying|lie|stuck|ive got|i have|from)\b/.test(t) || t.split(' ').length <= 4)) return { kind: 'lie', lies, ...(stance ? { stance } : {}) }

  const club = clubIn(t, p.bag)
  const read = readSpoken(text)
  if (
    club && !read.tags.length && !/\b(?:feet|green|yards?|pin)\b/.test(t) && t.split(' ').length <= 9 &&
    /^(?:(?:ill|im|lets|let me|gonna|going to|i will|i want|i want to|want to|i think|i|to|just) )*(?:use|using|hit|hitting|take|taking|go with|going with|grab|select|pick|choose|switch to|switching to|change to|give me|play|playing)\b/.test(t)
  ) return { kind: 'club', club }

  if (score) return score
  // A habit is something to ask about, not a note on one shot.
  if (/\b(?:keep|always|usually|never|often)\b/.test(t)) return undefined
  if (read.tags.some((x) => x !== 'good') || (moved && (club || read.tags.length))) return noteOf()
  return undefined
}

/** "Yes" or "no" to the card on screen. */
export function yesNo(text: string): boolean | undefined {
  const t = plainWords(text)
  if (/^(?:yes|yeah|yep|yup|correct|right|thats right|save|save it|save that|ok|okay|sounds good|do it|confirm)(?: please)?$/.test(t)) return true
  if (/^(?:no|nope|cancel|dont save|never mind|nevermind|wrong|thats wrong|stop)$/.test(t)) return false
  return undefined
}
