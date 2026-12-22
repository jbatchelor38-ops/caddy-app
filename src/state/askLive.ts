import { goalAdvice, goalLine, goalName, goalProgress } from '../domain/goal'
import { fromLie, LIE_NAMES, lieTip, stanceTip } from '../domain/lie'
import { OPTION_NAMES } from '../domain/options'
import type { OptionKind, Risk } from '../domain/options'
import { totals, toParLabel } from '../domain/scoring'
import type { BallLie, HazardKind, Hole, HoleScore, RoundGoal, Stance } from '../domain/types'
import { TOURNAMENT_ANSWER, TOURNAMENT_LINES } from '../domain/tournament'
import type { CaddyAnswer } from './ask'

/**
 * The shot in front of you, as the Caddy tab already worked it out. Ask Your
 * Caddy only reads from it, so an answer can never disagree with the screen.
 * It holds no map positions.
 */
export interface LiveHole {
  /** Hole in the round, from 1, and what the card calls it: "Oaks 5". */
  hole: number
  name: string
  par: number
  onTee: boolean
  /** Which course hole each hole of the round is. */
  order: { courseId: string; nine: number; number: number }[]
  roundId: string
  holes: Hole[]
  scores: HoleScore[]
  goal?: RoundGoal
  /** Why there's no advice yet: no GPS, not mapped, not there yet. */
  blocked?: string
  /** Tournament Mode: distances and the score, and nothing else. */
  tournament?: boolean
  /** You tapped your own target, so the advice is for that. */
  target: boolean
  /** Yards to the front, middle and back of the green, to a pin you set, and to your target. */
  to: { front?: number; middle?: number; back?: number; pin?: number; target?: number }
  /** What the shot plays like today, when that's different. */
  playsLike?: number
  wind?: string
  /** `play` finishes "I'd ...": "hit your 7 Iron", "lay up with your 5 Iron". */
  call?: { play: string; club?: string; why: string; approach: boolean; putt: boolean }
  options: { kind: OptionKind; club: string; approach: boolean; risk: Risk; reasons: string[]; why: string; leaves?: number }[]
  hazards: { kind: HazardKind; label: string; side: 'left' | 'right' | 'across'; reach: number; clear: number; clearToday?: number; alongside?: boolean; spot?: boolean }[]
  /** Clubs that suit the lie, and what each carries from it. */
  clubs: { name: string; carry: number }[]
  lie?: BallLie
  ifLie: (lie: BallLie) => { play?: string; cost?: string }
}

export type LiveIntent =
  | { kind: 'now' }
  | { kind: 'goForIt' }
  | { kind: 'safest' }
  | { kind: 'lie'; lies: BallLie[]; stance?: Stance }
  | { kind: 'hazard'; hazard?: HazardKind }
  | { kind: 'yardage'; to?: 'front' | 'middle' | 'back' | 'pin' | 'target' }
  | { kind: 'standing' }

type Fmt = (yards: number) => string
type Reply = (text: string, lines?: string[], follow?: string[]) => CaddyAnswer

const RISK: Record<Risk, string> = { low: 'low risk', some: 'some risk', high: 'high risk' }
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** One line each, so a long call is easy to read and folds. */
export const sentences = (s: string) => s.split(/(?<=[.!?]) (?=[A-Z])/).filter(Boolean)
/** Spare yards to want over water or out of bounds, and over sand or trees. */
const spare = (k: HazardKind) => (k === 'water' || k === 'ob' ? 10 : 5)
const NAMES: Record<HazardKind, string> = { water: 'water', bunker: 'bunker', trees: 'trees', ob: 'out of bounds' }

export const LIVE_QUESTIONS = ['What should I hit?', 'Should I go for the green?', 'What\u2019s my safest option?']

export const TOURNAMENT_QUESTIONS = ['How far to the middle?', 'What trouble is ahead?', 'How am I doing?']

/** What the caddy may still say in Tournament Mode. `live` holds no picks then, so there's nothing to leak. */
export function answerTournament(intent: { kind: string }, at: LiveHole, fmt: Fmt, reply: Reply): CaddyAnswer {
  // Straight distances only, even if a plays-like number ever gets this far.
  const live: LiveHole = { ...at, playsLike: undefined, hazards: at.hazards.map((h) => ({ ...h, clearToday: undefined })) }
  if (intent.kind === 'standing') {
    const t = totals(live.holes, live.scores)
    return reply(t.holesPlayed ? `${t.strokes} through ${t.holesPlayed} hole${t.holesPlayed === 1 ? '' : 's'}, ${toParLabel(t.strokes, t.parPlayed)}.` : 'No scores on the card yet.')
  }
  if (intent.kind === 'yardage') return { ...answerLive(intent as LiveIntent, live, fmt, reply), follow: undefined }
  if (intent.kind === 'hazard') {
    if (live.blocked) return reply(live.blocked)
    const kind = (intent as { hazard?: HazardKind }).hazard
    const found = live.hazards.filter((h) => !kind || h.kind === kind)
    return found.length ? reply('Straight distances, nothing added for wind or slope.', found.map((h) => hazardLine(h, fmt))) : reply(`No ${kind ? NAMES[kind] : 'trouble'} is mapped ahead of you on this hole.`)
  }
  return reply(TOURNAMENT_ANSWER, TOURNAMENT_LINES, TOURNAMENT_QUESTIONS.slice(0, 2))
}

export function answerLive(intent: LiveIntent, live: LiveHole, fmt: Fmt, reply: Reply): CaddyAnswer {
  if (intent.kind === 'standing') return standing(live, reply)
  if (intent.kind === 'lie') return whatIf(intent, live, reply)
  if (live.blocked) return reply(live.blocked, undefined, ['What club for 150?', 'How have I played this hole before?'])
  switch (intent.kind) {
    case 'now': {
      if (!live.call) return reply('I don\u2019t have a pick for this spot yet.')
      const target = live.target ? live.to.target : live.to.middle
      const plays = live.playsLike !== undefined ? `, plays like ${fmt(live.playsLike)}` : ''
      return reply(
        `${live.call.club ?? cap(live.call.play)}${target !== undefined ? `. ${fmt(target)} to ${live.target ? 'your target' : 'the green'}${plays}` : ''}.`,
        sentences(live.call.why),
        ['What\u2019s my safest option?', ...(live.call.approach ? [] : ['Should I go for the green?'])],
      )
    }
    case 'goForIt': return goForIt(live, fmt, reply)
    case 'safest': return safest(live, fmt, reply)
    case 'hazard': return hazards(intent.hazard, live, fmt, reply)
    case 'yardage': {
      const all: [string, number | undefined][] = [['Front', live.to.front], ['Middle', live.to.middle], ['Back', live.to.back], ['Pin', live.to.pin], ['Your target', live.to.target]]
      const wanted = intent.to && all.find(([k]) => k.toLowerCase().endsWith(intent.to!))
      if (wanted && wanted[1] === undefined) {
        return reply(intent.to === 'pin' ? 'You haven\u2019t set the pin on this hole. Tap the big yardage on the Hole tab to open Green View and set it.' : `The ${intent.to} isn\u2019t mapped on this hole.`, known(all, fmt))
      }
      const first = wanted ?? all.find(([k, v]) => k === (live.target ? 'Your target' : 'Middle') && v !== undefined) ?? all.find(([, v]) => v !== undefined)
      if (!first) return reply('This green isn\u2019t mapped yet, so I can\u2019t measure it.')
      const rest = all.filter((x) => x !== first)
      const middle = first[0] === (live.target ? 'Your target' : 'Middle')
      return reply(
        `${fmt(first[1]!)} to ${first[0] === 'Your target' ? 'your target' : `the ${first[0].toLowerCase()}`}${middle && live.playsLike !== undefined ? `, and it plays like ${fmt(live.playsLike)}` : ''}.`,
        known(rest, fmt),
        ['What should I hit?'],
      )
    }
  }
}

const known = (all: [string, number | undefined][], fmt: Fmt) => {
  const lines = all.flatMap(([k, v]) => (v === undefined ? [] : [`${k}: ${fmt(v)}`]))
  return lines.length ? lines : undefined
}

function goForIt(live: LiveHole, fmt: Fmt, reply: Reply): CaddyAnswer {
  const dist = live.to.middle !== undefined ? fmt(live.to.middle) : 'that far'
  if (live.target) return reply('You\u2019ve tapped your own target, so I\u2019m only looking at that. Tap Clear Target and ask me again.', undefined, ['What should I hit?'])
  if (live.call?.putt) return reply('You\u2019re already there. Get it close and make your putt.')
  const rec = live.options.find((o) => o.kind === 'recommended')
  const atGreen = live.options.find((o) => o.approach)
  const risk = (o: LiveHole['options'][number]) => `${cap(RISK[o.risk])}${o.reasons.length ? `: ${o.reasons.slice(0, 2).join('; ')}` : ''}.`
  if (rec?.approach) {
    const lay = live.options.find((o) => o.kind === 'safe' && !o.approach)
    return reply(
      `Yes, the ${rec.club} is the play for the green.`,
      [risk(rec), ...(lay ? [`If you\u2019d rather not, lay up with your ${lay.club}${lay.leaves !== undefined ? ` and leave about ${fmt(lay.leaves)}` : ''}.`] : [])],
      ['What\u2019s my safest option?'],
    )
  }
  if (atGreen && rec) {
    return reply(
      `I\u2019d lay up with your ${rec.club}${rec.leaves !== undefined ? ` and leave about ${fmt(rec.leaves)}` : ''}.`,
      [rec.why, `Going for it with your ${atGreen.club} is ${RISK[atGreen.risk]}${atGreen.reasons.length ? `: ${atGreen.reasons.slice(0, 2).join('; ')}` : ''}.`],
      ['What\u2019s my safest option?'],
    )
  }
  if (live.call?.approach) return reply(`Yes, ${live.call.play}.`, sentences(live.call.why))
  if (live.lie === 'recovery') return reply('No. Get it back in play first.', sentences(live.call?.why ?? ''))
  return reply(
    live.onTee ? `Not off this tee. It\u2019s ${dist} to the green, so get one in play first.` : `No, the green is out of reach. It\u2019s ${dist} from here${live.lie && live.lie !== 'fairway' && live.lie !== 'tee' ? ` ${fromLie(live.lie)}` : ''}.`,
    live.call ? [`I\u2019d ${live.call.play}${rec?.leaves !== undefined ? `, leaving about ${fmt(rec.leaves)}` : ''}.`] : undefined,
    ['What should I hit?'],
  )
}

function safest(live: LiveHole, fmt: Fmt, reply: Reply): CaddyAnswer {
  const rec = live.options.find((o) => o.kind === 'recommended')
  const safe = live.options.find((o) => o.kind === 'safe') ?? rec
  if (!safe) {
    if (!live.call) return reply('I don\u2019t have a pick for this spot yet.')
    return reply(`${cap(live.call.play)}. That\u2019s the sensible play here.`, sentences(live.call.why))
  }
  const leaves = safe.leaves !== undefined && !safe.approach ? `, leaving about ${fmt(safe.leaves)}` : ''
  if (safe === rec) {
    return reply(`The ${safe.club}. The caddy\u2019s call is the safest play here${leaves}.`, [
      `${cap(RISK[safe.risk])}${safe.reasons.length ? `: ${safe.reasons.slice(0, 2).join('; ')}` : ', with no mapped trouble in reach'}.`,
      ...(live.options.some((o) => o.kind === 'attack') ? [`The ${OPTION_NAMES.attack} choice, your ${live.options.find((o) => o.kind === 'attack')!.club}, takes on more.`] : []),
    ])
  }
  return reply(`Your ${safe.club}${leaves}.`, [safe.why, `The caddy\u2019s call is your ${rec!.club}, ${RISK[rec!.risk]}.`], ['Should I go for the green?'])
}

function hazards(kind: HazardKind | undefined, live: LiveHole, fmt: Fmt, reply: Reply): CaddyAnswer {
  const found = live.hazards.filter((h) => !kind || h.kind === kind)
  if (!found.length) {
    const other = live.hazards.length ? [`What I do have ahead: ${live.hazards.map((h) => h.label.toLowerCase()).join(', ')}.`] : []
    return reply(`No ${kind ? NAMES[kind] : 'trouble'} is mapped ahead of you on this hole.`, [...other, 'I only know the trouble that\u2019s been mapped, so trust your eyes too.'], ['What should I hit?'])
  }
  const across = found.filter((h) => h.side === 'across').sort((a, b) => a.clear - b.clear)
  const say = (h: LiveHole['hazards'][number]) => hazardLine(h, fmt)
  const h = across[0]
  if (!h) return reply(`Nothing to carry: ${found.length === 1 ? 'it\u2019s' : 'they\u2019re'} beside your line, not across it.`, found.map(say), ['What should I hit?'])
  const need = h.clearToday ?? h.clear
  const over = live.clubs.filter((c) => c.carry >= need + spare(h.kind)).sort((a, b) => a.carry - b.carry)[0]
  const what = NAMES[h.kind]
  return reply(
    `${fmt(need)} to carry the ${what}${h.clearToday !== undefined ? ' as it plays today' : ''}.`,
    [
      over
        ? `Your ${over.name} is the shortest club that clears it with room to spare: it carries about ${fmt(over.carry)}.`
        : `None of your clubs clears it with room to spare from here, so stay short: ${fmt(Math.max(0, h.reach - spare(h.kind)))} or less.`,
      ...found.map(say),
    ],
    ['Should I go for the green?', 'What should I hit?'],
  )
}

function hazardLine(h: LiveHole['hazards'][number], fmt: Fmt): string {
  return h.side === 'across'
      ? `${h.label}: ${fmt(h.reach)} to reach it, ${fmt(h.clear)} to carry it${h.clearToday !== undefined ? ` (${fmt(h.clearToday)} as it plays today)` : ''}.`
      : `${h.label}: ${h.spot ? `about ${fmt(h.reach)} out` : h.alongside ? `beside you now, and it runs to ${fmt(h.clear)}` : `from ${fmt(h.reach)} to ${fmt(h.clear)}`}.`
}

/** What a lie changes, for the shot in front of you when there is one. */
function whatIf(intent: Extract<LiveIntent, { kind: 'lie' }>, live: LiveHole, reply: Reply): CaddyAnswer {
  const lines: string[] = []
  const lies = intent.lies.slice(0, 2)
  const clubs = live.blocked ? [] : lies.map((l) => ({ l, ...live.ifLie(l) }))
  for (const l of lies) {
    const tip = lieTip(l)
    if (tip) lines.push(tip)
  }
  for (const c of clubs) if (c.cost) lines.push(c.cost)
  const st = stanceTip(intent.stance)
  if (st) lines.push(st)
  const picks = clubs.filter((c) => c.play)
  const text = picks.length
    ? `${picks.map((c) => `${cap(fromLie(c.l))}, ${c.play}`).join('. ')}.`
    : lines.shift() ?? 'That\u2019s a normal shot. Play it as the caddy calls it.'
  if (picks.length) lines.push('That\u2019s for the distance you have now. If that\u2019s where your ball is, tell me and I\u2019ll work out the full plan.')
  return reply(text, lines, picks.length ? lies.map((l) => `I\u2019m in ${l === 'recovery' ? 'the trees' : l === 'tee' ? 'the tee box' : l === 'fairway' ? 'the fairway' : LIE_NAMES[l].toLowerCase()}`) : ['What should I hit?'])
}

/** Score so far, and what the goal still needs. */
function standing(live: LiveHole, reply: Reply): CaddyAnswer {
  const t = totals(live.holes, live.scores)
  const goal = live.goal && goalProgress(live.goal, live.holes, live.scores)
  const lines = goal && live.goal ? [`${goalName(live.goal)}: ${goalLine(goal)}`, goalAdvice(goal) ?? ''].filter(Boolean) : ['Set a goal on the Card tab and I\u2019ll keep track of the pace for you.']
  if (!t.holesPlayed) return reply('No scores on the card yet.', lines)
  return reply(`${t.strokes} through ${t.holesPlayed} hole${t.holesPlayed === 1 ? '' : 's'}, ${toParLabel(t.strokes, t.parPlayed)}.`, lines, ['What do I need to shoot to break 90?'])
}
