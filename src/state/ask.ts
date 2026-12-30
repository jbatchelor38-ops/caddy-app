import { suggestClub } from '../domain/bag'
import type { HoleMode } from '../domain/gameplan'
import { distanceSuggestions, insights, realLateral, statsForClub } from '../domain/learning'
import { courseHandicap, roundRating } from '../domain/handicap'
import { HEAD_PCT_PER_MPH, STRONG_WIND_MPH, TAIL_PCT_PER_MPH } from '../domain/playsLike'
import { clubsForLie, fromLie, lieTip, stanceTip } from '../domain/lie'
import { goalLine, goalProgress } from '../domain/goal'
import { isRisky, MIN_PROFILE_SHOTS, realWorld } from '../domain/profile'
import { clubIn, liesIn, plainWords, stanceIn } from '../domain/spoken'
import { AFTER_SHOT, CALM_BREATH, PRE_SHOT_ROUTINE } from '../domain/mental'
import { practicePlan } from '../domain/practice'
import { gameRecord, gamesFor } from '../domain/practiceGames'
import { toParLabel } from '../domain/scoring'
import type { BallLie, Course, HazardKind } from '../domain/types'
import { TOURNAMENT_ANSWER, TOURNAMENT_LINES, tournamentOn } from '../domain/tournament'
import { answerLive, answerTournament, LIVE_QUESTIONS, sentences, TOURNAMENT_QUESTIONS } from './askLive'
import type { LiveHole, LiveIntent } from './askLive'
import { followUp } from './followUp'
import { caddyContext, practiceInput } from './caddyContext'
import type { CaddyContext } from './caddyContext'
import type { AppData } from './data'
import { countedHistory, pastPutts } from './imported'
import { challengeFor } from './practice'
import { courseAverages, pastToPar } from './stats'
import { planForCourse, roundDebrief, usualTee } from './plan'
import { tracking } from './tracking'
import { lastTimeHere, lastTimeLine, logPatterns, TAG_NAMES } from '../domain/caddyLog'

/**
 * "Ask your caddy": questions answered from your own numbers, on the phone,
 * for free. The questions are matched by keywords, and one that can't be
 * placed gets a question back, never a guess. A chat model could take over
 * later as another CaddyBrain: it would only work out what's being asked and
 * how to word the answer. The numbers always come from here.
 */

export type Intent =
  | LiveIntent
  | { kind: 'club'; yards: number; lies?: BallLie[] }
  | { kind: 'consistent'; worst?: boolean }
  | { kind: 'holeHistory'; at?: { courseId: string; nine: number; hole: number } }
  | { kind: 'thisHole' }
  | { kind: 'weakest' }
  | { kind: 'practice' }
  | { kind: 'hole'; courseId: string; nine: number; hole: number }
  | { kind: 'whichHole'; hole?: number; past?: boolean }
  | { kind: 'distances' }
  | { kind: 'misses' }
  | { kind: 'handicap' }
  | { kind: 'lastRound' }
  | { kind: 'scoring' }
  | { kind: 'clubDistance'; clubId: string }
  | { kind: 'wind' }
  | { kind: 'slope' }
  | { kind: 'target' }
  /** `exact` when you named the score to shoot, not the one to break. */
  | { kind: 'breakScore'; score: number; exact?: boolean }
  | { kind: 'area'; area: 'putting' | 'shortGame' | 'approach' | 'offTee' }
  | { kind: 'warmup' }
  | { kind: 'log' }
  | { kind: 'routine' }
  | { kind: 'reset' }
  | { kind: 'games' }
  /** The reasons behind the last answer, or the last answer again, both worked out afresh. */
  | { kind: 'more'; of: Intent }
  | { kind: 'again'; of: Intent }
  /** Asked for help, or not understood: `close` are the nearest questions I can answer. */
  | { kind: 'help'; asked?: boolean; close?: string[] }

export interface CaddyAnswer {
  question: string
  text: string
  lines?: string[]
  /** Questions worth asking next, as taps. */
  follow?: string[]
  /** I couldn't place the question, so this asks back. */
  unsure?: boolean
  /** What I took the question to be, so “what about the 6 iron?” can follow it. */
  about?: Intent
}

/**
 * Anything that can answer a question about your game. The built-in one
 * reads the phone's data directly. A chat model added later must be given
 * only caddyContext(d): numbers about your game, with no locations, names
 * or dates. It should be off until you turn it on, say what it sends, and
 * never carry an API key in the app itself.
 */
export type CaddyBrain = (question: string, d: AppData, ctx?: CaddyContext, live?: LiveHole, /** What the last answer was about. */ before?: Intent) => Promise<CaddyAnswer>

/** The built-in caddy: keyword matching over your own data. */
export const localBrain: CaddyBrain = async (question, d, ctx, live, before) => askCaddy(question, d, ctx, live, before)

const MODE_LABEL: Record<HoleMode, string> = { attack: 'Attack', steady: 'Steady', safe: 'Play safe' }
const has = (s: string, words: string[]) => words.some((w) => new RegExp(`\\b${w}`).test(s))

const TROUBLE: [HazardKind, RegExp][] = [
  ['water', /\b(?:water|creek|pond|lake|stream|marsh|river|ocean|ditch)\b/],
  ['bunker', /\b(?:bunkers?|sand(?! wedge)|traps?)\b/],
  ['trees', /\b(?:trees?|woods)\b/],
  ['ob', /\b(?:ob|out of bounds)\b/],
]

/** Works out what's being asked. */
export function parseQuestion(text: string, d: AppData): Intent {
  const fold = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const plain = (x: string) => fold(x).replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
  // Number words become digits, so "one fifty" is 150.
  const q = plainWords(fold(text))
  const words = ` ${plain(q)} `
  const is = (re: RegExp) => re.test(q)
  // Numbers, with any unit stuck to them: "150", "150y", "140 m". Feet, percents,
  // mph and hole counts aren't shot distances.
  const numbers = [...q.matchAll(/(?<![\d.])(\d{1,3})(?![\d.])\s*(yds?|yards?|y|meters?|metres?|m|ft|feet|foot|%|mph|holes?|putts?|strokes?|rounds?|percent)?(?![a-z])/g)]
  const shotYards = numbers.filter((m) => !m[2] || /^(y|m(?!ph))/.test(m[2])).map((m) => Number(m[1])).find((x) => x >= 10 && x <= 350)
  const withUnit = numbers.some((m) => m[2] && /^(y|m(?!ph))/.test(m[2]))
  const past = is(/\b(?:have i|did i|do i usually|usually|history|last time|average|before|normally)\b/) && !is(/\bhow (?:do|should|would) i play\b/)

  // A nine named with a hole number right after it: "How do I play Lakes 5?", "Lakes hole 5".
  for (const c of d.courses) {
    for (let n = 0; n < c.nines.length; n++) {
      const name = plain(c.nines[n].name)
      if (!name) continue
      const m = words.match(new RegExp(` ${name} (?:nine )?(?:hole |no |number )?(\\d{1,2}) `)) ?? words.match(new RegExp(` hole (\\d{1,2}) (?:on |at )?(?:the )?${name} `))
      const num = m ? Number(m[1]) : undefined
      if (num !== undefined && c.nines[n].holes.some((h) => h.number === num)) {
        return past ? { kind: 'holeHistory', at: { courseId: c.id, nine: n, hole: num } } : { kind: 'hole', courseId: c.id, nine: n, hole: num }
      }
    }
  }
  const holeNum = words.match(/ (?:hole (\d{1,2})|(\d{1,2})(?:st|nd|rd|th) hole) /)
  if (holeNum) return { kind: 'whichHole', hole: Number(holeNum[1] ?? holeNum[2]), ...(past ? { past } : {}) }
  if (is(/\b(?:this|the) hole\b|\bplayed (?:it )?here\b|\bhere before\b/) && past) return { kind: 'holeHistory' }
  if (is(/\bplay this hole\b|\bplan for this hole\b/)) return { kind: 'thisHole' }

  const brk = words.match(/ (break|under|below|shoot|shooting|breaking) (?:an? )?(\d{2,3}) (?!y|m |feet|ft)/)
  if (brk && Number(brk[2]) >= 30 && Number(brk[2]) <= 140) {
    return { kind: 'breakScore', score: Number(brk[2]) + (brk[1].startsWith('shoot') ? 1 : 0), ...(brk[1].startsWith('shoot') ? { exact: true } : {}) }
  }
  if (is(/\bhow am i doing\b|\bon (?:pace|track)\b|\bmy (?:goal|pace)\b|\bmy score (?:so far|today|now|right now)\b|\bwhat(?:s| is) my score$|\bwhere do i stand\b/)) return { kind: 'standing' }
  if (has(q, ['good score', 'target score', 'should i shoot', 'net par', 'good round'])) return { kind: 'target' }

  // A bare number is a distance only when it reads like one: "I shot 95" isn't.
  const distance = shotYards !== undefined && (withUnit || (!is(/\b(?:shot|scored?|scoring|strokes?|broke|rounds?|handicap|index)\b/) && (is(/\b(?:clubs?|hit|from|for|out|use|swing|away|carry|carries|into|to|at)\b/) || words.trim().split(' ').length <= 3)))
  // A shot distance wins over the other topics: "150 into the wind", "150 to a back right pin".
  if (distance && !has(q, ['how far', 'average', 'handicap'])) {
    const lies = liesIn(q)
    return { kind: 'club', yards: shotYards!, ...(lies.length ? { lies } : {}) }
  }

  // Trouble: how far to reach, carry or miss it.
  const trouble = TROUBLE.find(([, re]) => re.test(q))?.[0]
  if ((trouble && is(/\b(?:carry|clear|reach|avoid|far|over|where|short of|distance|yards|yardage)\b/)) || is(/\b(?:hazards?|trouble)\b.*\b(?:ahead|here|hole|far|carry|where)\b|\b(?:where|what|any)\b.*\b(?:hazards?|trouble)\b/)) {
    return { kind: 'hazard', ...(trouble ? { hazard: trouble } : {}) }
  }

  // Your Caddy Log: "What do I keep doing wrong?", "What does my log say?"
  if (has(q, ['caddy log', 'my log', 'my notes', 'keep doing', 'habit', 'mishit', 'topped', 'top it', 'topping', 'chunk', 'fat\\b', 'shank'])) return { kind: 'log' }
  if (is(/\bclubs?\b/) && is(/\b(?:consistent|consistency|reliabl[ey]|steadiest|steady|dependable|accurate|trust|best|worst|favorite|strongest|weakest|least|most)\b/) && !is(/\bbest club (?:for|to|from|here)\b/)) {
    return { kind: 'consistent', ...(is(/\b(?:worst|least|weakest)\b|\b(?:mishit|trouble)\b/) ? { worst: true } : {}) }
  }
  if (has(q, ['last round', 'debrief', 'how did i', 'yesterday', 'my last'])) return { kind: 'lastRound' }
  if (is(/\bwarm ?(?:up|ing up)\b/)) return { kind: 'warmup' }
  if (has(q, ['practice game', 'game to', 'score to beat', 'scores to beat', 'games'])) return { kind: 'games' }
  if (has(q, ['bad hole', 'blow up', 'blew up', 'blowup', 'reset', 'tilt', 'angry', 'frustrat', 'bounce back', 'big number'])) return { kind: 'reset' }
  if (has(q, ['routine', 'nerv', 'breath', 'calm', 'mental', 'pressure', 'anxious', 'tense\\b'])) return { kind: 'routine' }
  if (has(q, ['should i hit driver', 'should i use driver', 'hit driver', 'driver or', 'leave driver', 'lay up off the tee'])) return { kind: 'area', area: 'offTee' }

  // The shot in front of you.
  const lies = liesIn(q)
  const stance = stanceIn(q)
  if ((lies.length || stance) && is(/\b(?:if|from|out of|in|im|its|my ball|hit|play|off|with)\b/) && !is(/\b(?:often|percent|many|average|practice|work on|improve|get better)\b/)) {
    return { kind: 'lie', lies, ...(stance ? { stance } : {}) }
  }
  if (is(/\bgo(?:ing)? for (?:it|the green|the pin|the flag)\b|\breach the green\b|\bin (?:2|two)\b|\battack\b|\blay(?:ing)? up\b|\bget (?:there|home)\b/)) return { kind: 'goForIt' }
  if (is(/\bsaf(?:e|er|est)\b|\bconservative\b|\bbail ?out\b|\bsmart (?:play|shot)\b|\bstay out of trouble\b/)) return { kind: 'safest' }
  const spot = /\b(front|middle|center|back|pin|flag|target)\b/.exec(q)?.[1]
  if (is(/\bhow (?:far|long)\b|\bdistance\b|\byardage\b|\bhow many yards\b/) && !clubIn(q, d.bag) && (spot || is(/\b(?:green|left|am i|is it|is this|do i have|have i got|to go)\b/)) && !is(/\bdo i (?:hit|carry)\b/)) {
    const to = spot === 'center' ? 'middle' : spot === 'flag' ? 'pin' : (spot as 'front' | 'middle' | 'back' | 'pin' | 'target' | undefined)
    return { kind: 'yardage', ...(to ? { to } : {}) }
  }
  if (is(/\bwh(?:at|ich) (?:club )?(?:should|do|can|would|could) i (?:hit|use|play|take|swing)\b(?!.*\bbest\b)|\bwhat(?:s| is) (?:the|my|your) (?:play|call|shot|move|pick|club|advice|recommendation)\b|\bwh(?:at|ich) club(?: (?:here|now|is it|should i|do i|for this|to hit).*)?$|\bclub (?:here|now)\b|\bwhat (?:should|do) i do(?: here| now| from here)?$|\bbest club (?:here|for this)\b/) && !clubIn(q, d.bag)) return { kind: 'now' }

  if (has(q, ['weak', 'worst', 'losing', 'lose', 'cost me', 'costing', 'costs me'])) return { kind: 'weakest' }
  if (has(q, ['practi', 'drill', 'work on', 'improve', 'range\\b', 'get better', 'lower my'])) return { kind: 'practice' }
  if (has(q, ['handicap', 'handicp', 'my index', 'index\\b', 'strokes do i get'])) return { kind: 'handicap' }
  if (has(q, ['putt', 'green reading', 'lag\\b'])) return { kind: 'area', area: 'putting' }
  if (has(q, ['chip', 'pitch(?!ing wedge)', 'short game', 'up and down', 'bunker', 'sand shot', 'greenside'])) return { kind: 'area', area: 'shortGame' }
  if (has(q, ['approach', 'iron play', 'greens in reg', 'gir\\b'])) return { kind: 'area', area: 'approach' }
  if (has(q, ['wind\\b', 'windy', 'breeze', 'gust'])) return { kind: 'wind' }
  if (has(q, ['uphill', 'downhill', 'elevation', 'slope'])) return { kind: 'slope' }
  const club = clubIn(q, d.bag)
  if (club) return { kind: 'clubDistance', clubId: club.id }
  if (has(q, ['tee shot', 'fairway', 'off the tee', 'drive', 'driving'])) return { kind: 'area', area: 'offTee' }
  if (has(q, ['miss(?:es|ing|ed)?\\b', 'slic', 'hook', 'fade', 'draw', 'push', 'pull']) || is(/\b(?:go|goes|going|finish|finishes|always|keep|ball|shots?)\b.*\b(?:left|right)\b/)) return { kind: 'misses' }
  if (has(q, ['average', 'my scor', 'scoring', 'best round', 'best score', 'what do i shoot', 'usually shoot'])) return { kind: 'scoring' }
  if (has(q, ['distances?\\b', 'how far', 'carry', 'carries', 'yardages?\\b', 'my bag', 'in the bag', 'my clubs'])) return { kind: 'distances' }
  if (is(/^(?:help|what can (?:you|i) (?:do|ask|answer).*|what do you (?:do|know).*|how does this work|commands)$/)) return { kind: 'help', asked: true }
  return { kind: 'help', close: closest(q) }
}

/** What each question I can answer is about, for finding the nearest when one can't be placed. */
const TOPICS: [string, string][] = [
  ['What club for 150?', 'club yards yardage iron wood wedge hybrid swing'],
  ['What should I hit?', 'hit shot club play here caddy recommend advice'],
  ['Should I go for the green?', 'green reach attack layup risk'],
  ['What\u2019s my safest option?', 'safe careful option trouble risk'],
  ['How far to carry the water?', 'water carry hazard bunker trouble creek pond clear'],
  ['What if my ball is in deep rough?', 'rough lie bunker sand ball trees stuck'],
  ['How far to the middle?', 'far distance front back pin flag green'],
  ['How have I played this hole before?', 'hole history played before last time'],
  ['Which club am I most consistent with?', 'consistent club reliable best trust accurate'],
  ['What\u2019s my weakest area?', 'weak strokes losing costing bad worst problem'],
  ['What should I practice?', 'practice drill range improve lesson training better'],
  ['How did my last round go?', 'round last debrief yesterday played recap'],
  ['How do I break 90?', 'break score shoot target'],
  ['Where do I miss?', 'miss slice hook left right direction'],
  ['My distances', 'distance distances carry clubs bag'],
  ['My handicap', 'handicap index'],
  ['What do I average?', 'average score scoring best'],
  ['How is my putting?', 'putting putts putter green three'],
  ['How much does the wind matter?', 'wind breeze weather gust'],
  ['Pre-shot routine', 'routine nervous pressure calm focus breathe mental'],
  ['What does my Caddy Log say?', 'log notes habit mistakes'],
]
const FILLER = new Set('the and for with what whats how did does have has are was were you your can could should would will that this from they them there when where which who why about into just any all some get got tell show give need want like'.split(' '))

/** One slip in a short word, two in a long one. */
function near(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 2) return false
  if ((a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 2) return true
  const max = Math.min(a.length, b.length) >= 7 ? 2 : 1
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length] <= max
}

function closest(q: string): string[] {
  const said = q.split(' ').filter((w) => w.length > 2 && !FILLER.has(w))
  if (!said.length) return []
  return TOPICS.map(([question, about]) => {
    const topic = about.split(' ')
    return { question, score: said.filter((w) => topic.some((t) => near(w, t))).length }
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.question)
}

/** Questions to offer as taps, using a hole from the course you play most. */
export function suggestedQuestions(d: AppData, live?: LiveHole): string[] {
  if (live?.tournament || tournamentOn(d)) return TOURNAMENT_QUESTIONS
  if (live) {
    const water = live.hazards.find((h) => h.side === 'across')
    const name = water && { water: 'water', bunker: 'bunker', trees: 'trees', ob: 'out of bounds' }[water.kind]
    return [...(live.blocked ? [] : LIVE_QUESTIONS), ...(name && !live.blocked ? [`How far to carry the ${name}?`] : []), 'What if my ball is in deep rough?', 'How have I played this hole before?', 'How am I doing?', 'Which club am I most consistent with?']
  }
  const out = ['What club for 150?', 'What\u2019s my weakest area?']
  const course = homeCourse(d)
  if (course) {
    const nine = course.nines[0]
    const hole = nine?.holes.find((h) => h.tee) ?? nine?.holes[0]
    if (nine && hole) out.push(`How do I play ${nine.name} ${hole.number}?`)
  }
  out.push('What should I practice?', 'How did my last round go?', 'Where do I miss?', 'Which club am I most consistent with?')
  if (d.log.length) out.push('What does my Caddy Log say?')
  out.push('My distances', 'My handicap')
  return out
}

function homeCourse(d: AppData): Course | undefined {
  const plays = new Map<string, number>()
  for (const r of d.rounds) plays.set(r.courseId, (plays.get(r.courseId) ?? 0) + 1)
  return d.courses.slice().sort((a, b) => (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0))[0]
}

export function askCaddy(question: string, d: AppData, ctx: CaddyContext | undefined = undefined, live?: LiveHole, before?: Intent): CaddyAnswer {
  ctx ??= caddyContext(d)
  const intent = followUp(question, d, live, before) ?? parseQuestion(question, d)
  return { ...answer(intent, question, d, ctx, live), about: intent }
}

export function answer(intent: Intent, question: string, d: AppData, ctx: CaddyContext, live?: LiveHole): CaddyAnswer {
  const units = d.settings.units
  const u = units === 'yards' ? 'yd' : 'm'
  const toUnits = (y: number) => (units === 'yards' ? Math.round(y) : Math.round(y * 0.9144))
  const fmt = (y: number) => `${toUnits(y)} ${u}`
  const reply = (text: string, lines?: string[], follow?: string[]): CaddyAnswer => ({ question, text, lines, follow })
  // Worked out again, so it goes through the same limits and today's numbers.
  if (intent.kind === 'more' || intent.kind === 'again') {
    const a = answer(intent.of, question, d, ctx, live)
    if (intent.kind === 'again' || a.unsure) return a
    // The first reason has usually been said already, so it goes last.
    const [said, ...rest] = a.lines ?? []
    const [first, ...others] = said ? [...rest, said] : []
    return first ? { ...a, text: first, lines: others.length ? others : undefined } : reply(`That\u2019s all I have on it. ${a.text}`, undefined, a.follow)
  }
  // Nothing below may answer in Tournament Mode: distances and the score are all it gives.
  if (live?.tournament) return answerTournament(intent, live, fmt, reply)
  // Asked from a screen that doesn't follow the round: the same limits, with nothing to measure from.
  if (tournamentOn(d)) return reply(TOURNAMENT_ANSWER, TOURNAMENT_LINES)
  const noBag = 'Add your clubs and how far each one carries on the Game tab, and I can pick clubs for you.'

  /** How a hole has gone for you, and your notes from last time. */
  const history = (at: { courseId: string; nine: number; hole: number }): CaddyAnswer => {
    const course = d.courses.find((c) => c.id === at.courseId)
    const h = course && courseAverages(d, course.id)[at.nine]?.holes.find((x) => x.number === at.hole)
    const name = `${course?.nines[at.nine]?.name ?? 'Hole'} ${at.hole}`
    const notes = lastTimeLine(lastTimeHere(d.log, { courseId: at.courseId, nine: at.nine, holeNumber: at.hole }, live?.roundId), fmt)
    const plan = [`How do I play ${name}?`]
    if (!h?.played || h.average === undefined) {
      return reply(`I don\u2019t have a score for you on ${name} yet.`, [...(notes ? [notes] : []), 'Finish a round here, or tell me which holes an imported round was on (Card tab, open the round, Add Details).'], plan)
    }
    const over = h.toPar ?? 0
    return reply(
      `You average ${h.average} on ${name}, a par ${h.par}${over ? `: ${Math.abs(over)} ${over > 0 ? 'over' : 'under'}` : ''}.`,
      [
        `From ${h.played} round${h.played === 1 ? '' : 's'}. Your best there is ${h.best}.`,
        ...(h.played >= 3 ? [`Par or better ${h.parOrBetter}% of the time, double bogey or worse ${h.doubles}%.`] : ['That\u2019s only a few times, so don\u2019t read much into it.']),
        ...(notes ? [notes] : []),
      ],
      plan,
    )
  }
  const weekly = (): string[] => {
    const c = challengeFor(d, Date.now())
    return [c.done ? `This week\u2019s challenge is done: ${c.best} at ${c.game.name}.` : `This week\u2019s challenge: ${c.game.name}, ${c.target} or better${c.best !== undefined ? ` (your best this week is ${c.best})` : ''}.`]
  }
  const notInRound = (what: string, follow: string[]) => reply(`${what} Start a round and ask me from your ball.`, undefined, follow)

  switch (intent.kind) {
    case 'now':
      if (live) return answerLive(intent, live, fmt, reply)
      return { ...reply('From how far? Tell me the distance, like \u201c150\u201d, and I\u2019ll pick the club.', undefined, ['What club for 100?', 'What club for 150?', 'What club for 180?']), unsure: true }
    case 'goForIt':
      if (live) return answerLive(intent, live, fmt, reply)
      return notInRound('That depends on the distance, the lie and what\u2019s in the way.', ['My distances'])
    case 'safest':
      if (live) return answerLive(intent, live, fmt, reply)
      return notInRound('The safe play depends on the hole.', suggestedQuestions(d).filter((x) => x.startsWith('How do I play')))
    case 'withClub':
      if (live) return answerLive(intent, live, fmt, reply, d.bag.find((c) => c.id === intent.clubId)?.name)
      return intent.clubId ? answer({ kind: 'clubDistance', clubId: intent.clubId }, question, d, ctx) : notInRound('That depends on the shot.', ['My distances'])
    case 'layUp':
      if (live) return answerLive(intent, live, fmt, reply)
      return notInRound('Where to lay up depends on the hole.', ['My distances'])
    case 'hazard':
      if (live) return answerLive(intent, live, fmt, reply)
      return notInRound('I measure the trouble from where you\u2019re standing.', suggestedQuestions(d).filter((x) => x.startsWith('How do I play')))
    case 'yardage':
      if (live) return answerLive(intent, live, fmt, reply)
      return notInRound('I measure that from where you\u2019re standing.', ['My distances'])
    case 'standing':
      if (live) return answerLive(intent, live, fmt, reply)
      return answer({ kind: 'scoring' }, question, d, ctx)
    case 'lie': {
      if (live) return answerLive(intent, live, fmt, reply)
      const tips = [...intent.lies.map(lieTip), stanceTip(intent.stance)].filter((t): t is string => Boolean(t))
      return reply(tips[0] ?? 'That\u2019s a normal lie, so play your usual club.', [...tips.slice(1), 'During a round, tell me your lie and I\u2019ll pick the club for it.'], ['My distances'])
    }
    case 'thisHole': {
      const at = live?.order[live.hole - 1]
      if (at) return answer({ kind: 'hole', courseId: at.courseId, nine: at.nine, hole: at.number }, question, d, ctx, live)
      return answer({ kind: 'whichHole' }, question, d, ctx)
    }
    case 'holeHistory': {
      const here = live?.order[live.hole - 1]
      const at = intent.at ?? (here && { courseId: here.courseId, nine: here.nine, hole: here.number })
      return at ? history(at) : answer({ kind: 'whichHole', past: true }, question, d, ctx)
    }
    case 'consistent': {
      const rows = d.bag.filter((c) => c.enabled && c.carry > 0).flatMap((c) => {
        const p = realWorld(d.shots, c, statsForClub(ctx.clubs, c))
        return p ? [{ c, p }] : []
      })
      const enough = rows.filter((x) => x.p.shots >= MIN_PROFILE_SHOTS).sort((a, b) => (intent.worst ? b.p.rate - a.p.rate : a.p.rate - b.p.rate) || b.p.shots - a.p.shots)
      if (enough.length < 2) {
        const most = rows.sort((a, b) => b.p.shots - a.p.shots)[0]
        return reply(`I need at least ${MIN_PROFILE_SHOTS} logged shots with two clubs to compare them.`, [most ? `The most so far is your ${most.c.name}, with ${most.p.shots}.` : 'None are logged yet. Tap At My Ball during a round to log them.'], ['My distances', 'Where do I miss?'])
      }
      const words = ({ c, p }: (typeof enough)[number]) => `${c.name}: ${p.mishits} mishit${p.mishits === 1 ? '' : 's'} in your last ${p.shots}, usually ${fmt(p.low)} to ${fmt(p.high)}.`
      const last = enough[enough.length - 1]
      return reply(
        `Your ${enough[0].c.name}${intent.worst ? ' has given you the most trouble' : ''}.`,
        [...enough.slice(0, 3).map(words), ...(!intent.worst && enough.length > 3 && isRisky(last.p) ? [`The one to be careful with is your ${last.c.name}: ${last.p.mishits} mishits in ${last.p.shots}.`] : []), 'Counting every full swing you logged, good and bad.'],
        ['My distances', intent.worst ? 'What should I practice?' : 'Which is my worst club?'],
      )
    }
    case 'club': {
      // The number is in your units; the bag is in yards.
      const yards = units === 'yards' ? intent.yards : intent.yards / 0.9144
      // You come up short more than long: pick for a few yards more.
      const short = ctx.greens.depth === 'short'
      const lie = intent.lies?.[0]
      const advice = suggestClub(lie ? clubsForLie(ctx.bag, lie) : ctx.bag, short ? yards + 4 : yards)
      if (!advice) return reply(noBag)
      const lines: string[] = [...new Set((intent.lies ?? []).map(lieTip))].filter((t): t is string => Boolean(t))
      // Between clubs, the one to hit goes first.
      let first = advice.club
      let second = advice.alternative
      if (advice.kind === 'between' && first && second && short && second.carry > first.carry) [first, second] = [second, first]
      for (const c of [first, second]) {
        if (!c) continue
        const st = statsForClub(ctx.clubs, c)
        lines.push(`Your ${c.name} carries ${fmt(c.carry)} in your bag${st && st.count >= 5 ? `; your good logged shots finish about ${fmt(st.middle)}, roll included` : ''}.`)
      }
      if (advice.kind === 'between') {
        lines.push(short
          ? 'Most of your missed greens are short, so take the longer one unless it\u2019s downwind or downhill.'
          : 'Between clubs: the longer one into the wind or uphill, the shorter one downwind or downhill.')
      } else if (short && advice.kind === 'full') {
        lines.push('Picked for a few yards past the flag, since most of your missed greens are short.')
      }
      if (advice.kind === 'full' && advice.club && advice.club.carry - yards >= 7) {
        lines.push(`That\u2019s ${fmt(advice.club.carry - yards)} less than a full ${advice.club.name}: smooth it, or choke down an inch.`)
      }
      lines.push(live && !live.blocked ? 'That\u2019s on flat ground with no wind. For the shot you have now, ask \u201cWhat should I hit?\u201d' : 'That\u2019s on flat ground with no wind. On the course, the Caddy tab adds the wind and the slope.')
      const label = advice.kind === 'between' && first && second ? `${first.name} or ${second.name}` : advice.label
      return reply(`${label} for ${intent.yards} ${u}${lie ? ` ${fromLie(lie)}` : ''}.`, lines, live && !live.blocked ? ['What should I hit?', 'My distances'] : ['My distances'])
    }
    case 'weakest':
    case 'practice': {
      const plan = practicePlan(practiceInput(ctx, fmt))
      if (!plan.focus.length) return reply(plan.basis, undefined, ['My handicap'])
      if (intent.kind === 'weakest') {
        const f = plan.focus[0]
        return reply(
          `${f.title}. ${f.why}`,
          [
            ...(f.strokes !== undefined ? [`That\u2019s roughly ${f.strokes} strokes a round against a typical ${plan.goal} handicap.`] : []),
            `Try this: ${f.drills[0].name}. ${f.drills[0].how}`,
          ],
          ['What should I practice?'],
        )
      }
      const [a, b, c] = plan.focus
      return reply(
        `Your practice plan starts with ${a.title.toLowerCase()} (${a.minutes} min)${b ? `${c ? ', then' : ' and'} ${b.title.toLowerCase()} (${b.minutes})` : ''}${c ? ` and ${c.title.toLowerCase()} (${c.minutes})` : ''}.`,
        [`First drill: ${a.drills[0].name}. ${a.drills[0].how}`, ...weekly()],
        ['What\u2019s my weakest area?'],
      )
    }
    case 'area': {
      const plan = practicePlan(practiceInput(ctx, fmt))
      const f = plan.all.find((x) => x.area === intent.area)
      const name = { putting: 'putting', shortGame: 'short game', approach: 'approach shots', offTee: 'tee shots' }[intent.area]
      const lines: string[] = []
      if (intent.area === 'offTee' && live?.onTee && !live.blocked && live.call && /driver/i.test(question)) {
        const yes = /driver/i.test(live.call.club ?? '')
        return reply(yes ? 'Yes, driver is the call off this tee.' : `I\u2019d ${live.call.play} here.`, sentences(live.call.why), ['What\u2019s my safest option?'])
      }
      if (intent.area === 'offTee') {
        const fw = ctx.fairways
        if (fw.pct !== undefined) lines.push(`You hit ${Math.round(fw.pct)}% of fairways${fw.side ? `, and miss ${fw.side} more` : ''}.`)
        lines.push('Hit driver where the landing area is wide. Where water or out of bounds is in reach, or the fairway pinches, the game plan picks the club that stays short of it. A ball in play beats 20 extra yards.')
      }
      if (!f) return reply(`Not enough tracked to judge your ${name} yet. Enter putts, fairways and greens on the card, or import your 18Birdies rounds.`, lines.length ? lines : undefined)
      return reply(
        `${f.why}`,
        [...lines, ...(f.strokes !== undefined && f.strokes > 0 ? [`About ${f.strokes} strokes a round against a typical ${plan.goal} handicap.`] : []), ...f.drills.slice(0, 2).map((dr) => `${dr.name}: ${dr.how}`)],
        ['What should I practice?'],
      )
    }
    case 'warmup':
      return reply('A 15-minute warm-up before you play:', [
        '10 lag putts from 30 feet, to feel the speed of the greens.',
        '10 short chips, landing them a yard onto the green.',
        '10 half wedges, then 5 balls each with a mid iron and your hybrid.',
        '5 drives at a target, then the club you\u2019ll hit on the 1st tee. Stop while it\u2019s going well.',
      ], ['How do I play hole 1?'])
    case 'routine':
      return reply(
        `Before every full shot: ${CALM_BREATH.breaths} slow breaths when you need them (in for ${CALM_BREATH.inhale}, out for ${CALM_BREATH.exhale}), then the same five steps.`,
        [...PRE_SHOT_ROUTINE.map((s) => `${s.cue}. ${s.how}`), AFTER_SHOT],
        ['What do I do after a bad hole?', 'What should I practice?'],
      )
    case 'reset':
      return reply('After a bad hole, reset before the next tee:', [
        'Give it 10 seconds, then put it away. Don\u2019t try to win the strokes back on the next hole: that\u2019s how one bad hole becomes two.',
        `Breathe in for ${CALM_BREATH.inhale} and out for ${CALM_BREATH.exhale}, ${CALM_BREATH.breaths} times, walking to the next tee.`,
        'Make the next hole simple: the club that keeps you in play off the tee, and the middle of the green.',
        'Set a small goal: bogey or better on the next hole.',
        'During a round, the Play tab shows a reset tip after a bad hole, with a Breathe button.',
      ], ['Pre-shot routine', 'What should I practice?'])
    case 'games': {
      const plan = practicePlan(practiceInput(ctx, fmt))
      const { forYou } = gamesFor(plan.focus.map((f) => f.area))
      return reply('Practice games for your weak spots, with the score to beat:', forYou.map((g) => {
        const r = gameRecord(g, d.practice, plan.level)
        return `${g.name}: ${r.toBeat} of ${g.max} ${r.starter ? 'to aim for' : 'to beat (your best)'}. ${g.setup}`
      }), ['What should I practice?'])
    }
    case 'breakScore': {
      const aim = intent.exact ? `shoot ${intent.score - 1}` : `break ${intent.score}`
      if (live) {
        const nine = live.holes.length <= 9
        // Breaking 90 on a nine means keeping half of it.
        const target = nine && intent.score >= 60 ? Math.floor((intent.score - 1) / 2) : intent.score - 1
        const p = goalProgress({ kind: 'custom', target }, live.holes, live.scores)
        if (p) {
          return reply(
            p.state === 'made' || p.state === 'missed' ? goalLine(p) : p.state === 'gone' ? `To ${aim} is out of reach today.` : `${p.left} or better on the ${p.holesLeft === 1 ? 'last hole' : p.scored ? `last ${p.holesLeft} holes` : `${p.holesLeft} holes`}.`,
            [
              ...(target !== intent.score - 1 ? [`You\u2019re playing nine, so that\u2019s half: ${target} for these holes.`] : []),
              ...(p.holesLeft && p.state !== 'gone' ? [`They\u2019re a par ${p.parLeft}, so that\u2019s ${p.left === p.parLeft ? 'even par' : `${Math.abs(p.left - p.parLeft)} ${p.left > p.parLeft ? 'over' : 'under'}`} from here.`] : []),
              ...(p.scored && p.state !== 'made' && p.state !== 'missed' ? [goalLine(p)] : []),
            ],
            ['How am I doing?', 'What should I hit?'],
          )
        }
      }
      const course = homeCourse(d)
      const pars = course ? (course.nines.length >= 2 ? [0, 1] : [0, 0]).flatMap((n) => course.nines[n].holes) : []
      const par = intent.score < 60 ? 36 : pars.length === 18 ? pars.reduce((a, h) => a + h.par, 0) : 72
      const count = intent.score < 60 ? 9 : 18
      const allowed = intent.score - 1 - par
      const lines: string[] = []
      if (allowed < 0) return reply(`To ${aim} you\u2019d have to go under par, ${par}, by ${-allowed}.`, undefined, ['What\u2019s my weakest area?'])
      if (allowed >= count) {
        const doubles = allowed - count
        lines.push(`To shoot ${intent.score - 1} on a par ${par}, you can bogey every hole${doubles ? ` and make ${doubles} double${doubles === 1 ? '' : 's'}` : ''}.`)
        if (course && count === 18 && pars.length === 18 && doubles > 0) {
          const hardest = pars.map((h, i) => ({ h, i })).filter((x) => x.h.handicap).sort((a, b) => a.h.handicap! - b.h.handicap!).slice(0, Math.min(doubles, 18))
          if (hardest.length) lines.push(`Take your doubles on the hardest holes: ${hardest.slice(0, 6).map((x) => `${course.nines[x.i < 9 ? 0 : course.nines.length >= 2 ? 1 : 0].name} ${x.h.number}`).join(', ')}${hardest.length > 6 ? ' and so on' : ''}.`)
        }
      } else {
        lines.push(`To shoot ${intent.score - 1} on a par ${par}, you need ${count - allowed} pars and bogeys everywhere else.`)
      }
      lines.push('The rounds that get there have no triples: after a bad shot, get back to the fairway first. Avoid penalties, and two-putt from anywhere.')
      if (ctx.scoring.average) lines.push(`Your recent average is ${ctx.scoring.average}${ctx.scoring.best ? ` and your best is ${ctx.scoring.best}` : ''}.`)
      return reply(`Here\u2019s what it takes to ${aim}.`, lines, ['What\u2019s my weakest area?'])
    }
    case 'whichHole': {
      // In a round, a hole number is that hole of the round.
      const at = live && intent.hole ? live.order[intent.hole - 1] : undefined
      if (at) return intent.past ? history({ courseId: at.courseId, nine: at.nine, hole: at.number }) : answer({ kind: 'hole', courseId: at.courseId, nine: at.nine, hole: at.number }, question, d, ctx, live)
      const course = homeCourse(d)
      const names = course?.nines.map((n) => n.name).filter(Boolean) ?? []
      if (!course || !names.length) return reply('Add a course on the Play tab first, then ask about any of its holes.')
      const n = intent.hole ?? 1
      return { ...reply(
        intent.hole ? `Which nine? Name it with the hole, like \u201c${names[0]} ${n}\u201d.` : `Which hole? Name the nine and the number, like \u201c${names[0]} ${n}\u201d.`,
        undefined,
        names.map((x) => (intent.past ? `How have I played ${x} ${n} before?` : `How do I play ${x} ${n}?`)),
      ), unsure: true }
    }
    case 'hole': {
      const course = d.courses.find((c) => c.id === intent.courseId)!
      const tee = usualTee(d, course)
      const plan = planForCourse(d, course, [intent.nine], tee, fmt, ctx.index)
      const hp = plan.holes.find((h) => h.hole.number === intent.hole)
      const name = `${course.nines[intent.nine].name} ${intent.hole}`
      if (!hp) return reply(`I couldn\u2019t find ${name}.`)
      const head = `${name}: par ${hp.hole.par}${hp.yards ? `, ${fmt(hp.yards)} from the ${tee} tees` : ''}.`
      if (!hp.mapped) {
        return reply(`${head} It isn\u2019t mapped yet. Map its tee and green on the Hole tab and I can plan it.`, hp.strokes ? [`You get ${hp.strokes === 1 ? 'a stroke' : `${hp.strokes} strokes`} here, so ${hp.yourPar} is your par.`] : undefined)
      }
      const club = hp.club ? ` with your ${hp.club.name}${hp.clubOr ? ` or ${hp.clubOr.name}` : ''}` : ''
      return reply(`${head} ${MODE_LABEL[hp.mode]}${club}.`, hp.notes, [`How do I play ${course.nines[intent.nine].name} ${intent.hole < course.nines[intent.nine].holes.length ? intent.hole + 1 : 1}?`])
    }
    case 'distances': {
      if (!ctx.bag.length) return reply(noBag)
      const lines = ctx.bag.map((c) => {
        const s = statsForClub(ctx.clubs, c)
        return `${c.name}: ${fmt(c.carry)}${s && s.count >= 5 ? ` (logged shots: about ${fmt(s.middle)} with roll, ${s.count} shots)` : ''}`
      })
      return reply('Your carries, from the Game tab:', lines, ['What club for 150?'])
    }
    case 'misses': {
      const found = insights(ctx.fairways, ctx.greens, ctx.clubs)
      if (!found.length) {
        return reply('No clear pattern yet. Mark fairways and greens on the card, or import your 18Birdies rounds, and I\u2019ll find it.')
      }
      return reply(`From your last ${ctx.recentRounds} rounds:`, found.map((i) => `${i.title}. ${i.detail}`), ['What should I practice?'])
    }
    case 'handicap': {
      if (ctx.index === undefined) return reply('Three scores are needed for a handicap. Finish rounds on rated tees, or import your 18Birdies rounds.')
      const t = tracking(d)
      const lines = [t.handicap.index !== undefined ? 'Worked out the World Handicap System way from your scores. An estimate, not an official index.' : 'This is the newest handicap from your 18Birdies rounds.']
      if (t.nextCourseHandicap) lines.push(`On ${t.nextCourseHandicap.where} you get ${t.nextCourseHandicap.strokes} strokes.`)
      return reply(`About ${ctx.index.toFixed(1)}.`, lines, ['What\u2019s my weakest area?'])
    }
    case 'lastRound': {
      const r = d.rounds.filter((x) => x.finishedAt).sort((a, b) => b.startedAt - a.startedAt)[0]
      // A round kept in both apps: the app's own copy has the full details.
      const h = countedHistory(d).slice().sort((a, b) => b.at - a.at)[0]
      if (r && (!h || r.startedAt >= h.at)) {
        const course = d.courses.find((c) => c.id === r.courseId)
        if (!course) return reply(`Your last round was at ${r.courseName}, but that course isn\u2019t on the phone any more, so I can\u2019t go through it.`)
        const db = roundDebrief(d, r, course)
        if (!db.played) return reply('Your last round has no scores entered.')
        const lines = [
          ...(db.target !== undefined ? [`Net par at your current handicap was ${db.target}: ${db.strokes - db.target === 0 ? 'right on it' : `${Math.abs(db.strokes - db.target)} ${db.strokes > db.target ? 'over' : 'under'}`}.`] : []),
          ...db.leaks.map((l) => `${l.title}: ${l.strokes} ${l.strokes === 1 ? 'stroke' : 'strokes'} (${l.detail.toLowerCase()}).`),
          ...(db.practice ? [`To work on: ${db.practice}`] : []),
        ]
        return reply(`${db.strokes} (${toParLabel(db.strokes, db.par)}) at ${r.courseName}, ${new Date(r.startedAt).toLocaleDateString()}.`, lines, ['What should I practice?'])
      }
      if (h) {
        const parts = [
          pastPutts(h) !== undefined ? `${pastPutts(h)} putts` : '',
          h.fairways?.tracked ? `${h.fairways.hit} of ${h.fairways.tracked} fairways` : '',
          h.greens?.tracked ? `${h.greens.hit} of ${h.greens.tracked} greens` : '',
        ].filter(Boolean)
      const over = pastToPar(d, h)
        return reply(
          `${h.strokes}${over !== undefined ? ` (${over > 0 ? '+' : ''}${over})` : ''} at ${h.courseName}, ${new Date(h.at).toLocaleDateString()}, from 18Birdies.`,
          parts.length ? [parts.join(', ') + '.', 'Finish a round in this app for the full debrief: where the strokes went and what to practice.'] : undefined,
          ['What should I practice?'],
        )
      }
      return reply('No finished rounds yet. Finish one on the Play tab and I\u2019ll go through it with you.')
    }
    case 'scoring': {
      const s = ctx.scoring
      if (!s.rounds) return reply('No full 18-hole rounds yet.')
      return reply(
        `You average ${s.average} over your last ${Math.min(10, s.rounds)} full rounds. Your best is ${s.best}.`,
        s.puttsPerRound ? [`${s.puttsPerRound} putts a round.`] : undefined,
        ['What\u2019s my weakest area?'],
      )
    }
    case 'clubDistance': {
      const c = ctx.bag.find((x) => x.id === intent.clubId) ?? d.bag.find((x) => x.id === intent.clubId)
      if (!c) return reply(noBag)
      const s = statsForClub(ctx.clubs, c)
      const lines: string[] = []
      if (s && s.count >= 3) {
        lines.push(`From ${s.count} logged shots it goes about ${fmt(s.middle)} with roll, usually ${fmt(s.low)} to ${fmt(s.high)}.`)
        const lat = realLateral(s)
        if (lat !== undefined && Math.abs(lat) >= 3) lines.push(`It finishes about ${fmt(Math.abs(lat))} ${lat > 0 ? 'right' : 'left'} of where you aim, so the caddy aims a little ${lat > 0 ? 'left' : 'right'}.`)
        const sugg = distanceSuggestions([c], ctx.clubs)[0]
        if (sugg) lines.push(`Your shots say it carries nearer ${fmt(sugg.yards)}. Check them on the Game tab before you change it.`)
      } else {
        lines.push('Log a few shots with it from the Caddy tab during a round and I\u2019ll check that number against where they really go.')
      }
      return reply(`Your ${c.name} carries ${fmt(c.carry)} in your bag.`, lines, ['My distances'])
    }
    case 'wind': {
      if (live?.wind && !live.blocked) {
        const mid = live.target ? live.to.target : live.to.middle
        return reply(`${live.wind}.`, [
          ...(mid !== undefined ? [live.playsLike !== undefined ? `Your ${fmt(mid)} plays like ${fmt(live.playsLike)}, with everything counted.` : `It doesn\u2019t change this ${fmt(mid)} shot enough to matter.`] : []),
          'Forecast wind can differ under the trees, so check the treetops and the flag.',
        ], ['What should I hit?'])
      }
      const seven = ctx.bag.find((c) => /^7\s*i/i.test(c.name)) ?? ctx.bag[Math.floor(ctx.bag.length / 2)]
      const base = seven?.carry ?? 150
      const into = base * (1 + 10 * HEAD_PCT_PER_MPH)
      const down = base * (1 - 10 * TAIL_PCT_PER_MPH)
      return reply('Into the wind it plays longer; downwind, only a little shorter.', [
        `Into a 10 mph wind a ${fmt(base)} shot plays like ${fmt(into)}: about one more club.`,
        `Downwind at 10 mph it plays like ${fmt(down)}. The ball loses spin downwind, so it doesn\u2019t gain as much as it loses into the wind.`,
        `Past ${STRONG_WIND_MPH} mph the numbers get rough: take at least one more club and swing easy to keep it low.`,
        'On the course, the Caddy tab works this out from the live wind for every shot.',
      ], ['What club for 150?'])
    }
    case 'slope':
      return reply('About a yard for every 3 feet up or down.', [
        'Uphill plays longer, downhill plays shorter. Under 6 feet I treat it as flat, since GPS heights aren\u2019t that exact.',
        'On the course, the Caddy tab adds the slope from the map\u2019s height data when it can get it.',
      ])
    case 'target': {
      const course = homeCourse(d)
      if (!course || ctx.index === undefined) return reply('I need a handicap and a course for that. Import your 18Birdies rounds or finish three rounds here.')
      const order = course.nines.length >= 2 ? [0, 1] : [0]
      const tee = usualTee(d, course)
      const rating = roundRating(course, { nineOrder: order, tee })
      const par = order.reduce((a, n) => a + course.nines[n].holes.reduce((b, h) => b + h.par, 0), 0)
      const strokes = rating ? courseHandicap(ctx.index, rating, order.length === 1 ? 9 : 18) : Math.round(ctx.index)
      const where = `${course.name}${order.length > 1 ? ` (${order.map((n) => course.nines[n].name).join(' / ')})` : ''} from the ${tee} tees`
      return reply(`A good day at ${where} is about ${par + strokes}.`, [
        `That\u2019s par ${par} plus the ${strokes} strokes your ${ctx.index.toFixed(1)} index gets there${rating ? '' : ' (no rating for those tees, so it\u2019s rough)'}.`,
        'Most rounds land a few over it. Beat it and your handicap comes down.',
        ...(ctx.scoring.average ? [`Your recent average is ${ctx.scoring.average}.`] : []),
      ], ['What\u2019s my weakest area?'])
    }
    case 'log': {
      const p = logPatterns(d.log)
      if (!p.notes) {
        return reply('Your Caddy Log is empty. During a round, tap Log on the map after a shot and tap what really happened (topped, left, in the water). I\u2019ll spot the habits.')
      }
      const lines: string[] = []
      if (p.top.length) lines.push(`You log ${p.top.slice(0, 3).map((t) => `${TAG_NAMES[t.tag].toLowerCase()} (${t.count})`).join(', ')} most.`)
      if (p.worstClub) lines.push(`Most mishits: your ${p.worstClub.club}, ${p.worstClub.mishits} of your last ${p.worstClub.count} notes with it.`)
      lines.push(...p.tips)
      return reply(`From ${p.notes} note${p.notes === 1 ? '' : 's'} over ${p.rounds} round${p.rounds === 1 ? '' : 's'}:`, lines, ['What should I practice?', 'Where do I miss?'])
    }
    case 'help': {
      if (intent.asked) return reply('I answer from your own rounds, shots and bag. Try one of these:', undefined, suggestedQuestions(d, live).slice(0, 6))
      if (intent.close?.length) return { ...reply('I\u2019m not sure what you\u2019re asking. Did you mean one of these?', undefined, intent.close), unsure: true }
      return { ...reply('I didn\u2019t follow that. Is it about a club, a hole, your scores or your practice?', undefined, suggestedQuestions(d, live).slice(0, 5)), unsure: true }
    }
  }
}
