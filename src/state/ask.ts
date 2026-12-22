import { suggestClub } from '../domain/bag'
import type { HoleMode } from '../domain/gameplan'
import { distanceSuggestions, insights, matchClub, realLateral, statsForClub } from '../domain/learning'
import { courseHandicap, roundRating } from '../domain/handicap'
import { HEAD_PCT_PER_MPH, STRONG_WIND_MPH, TAIL_PCT_PER_MPH } from '../domain/playsLike'
import { AFTER_SHOT, CALM_BREATH, PRE_SHOT_ROUTINE } from '../domain/mental'
import { practicePlan } from '../domain/practice'
import { gameRecord, gamesFor } from '../domain/practiceGames'
import { toParLabel } from '../domain/scoring'
import type { Club, Course } from '../domain/types'
import { caddyContext, practiceInput } from './caddyContext'
import type { CaddyContext } from './caddyContext'
import type { AppData } from './data'
import { countedHistory, pastPutts } from './imported'
import { pastToPar } from './stats'
import { planForCourse, roundDebrief, usualTee } from './plan'
import { tracking } from './tracking'
import { logPatterns, TAG_NAMES } from '../domain/caddyLog'

/**
 * "Ask your caddy": questions answered from your own numbers, on the phone,
 * for free. The questions are matched by keywords. A chat model could take
 * over later as another CaddyBrain, handed caddyContext(d) as what it knows.
 */

export type Intent =
  | { kind: 'club'; yards: number }
  | { kind: 'weakest' }
  | { kind: 'practice' }
  | { kind: 'hole'; courseId: string; nine: number; hole: number }
  | { kind: 'whichHole'; hole?: number }
  | { kind: 'distances' }
  | { kind: 'misses' }
  | { kind: 'handicap' }
  | { kind: 'lastRound' }
  | { kind: 'scoring' }
  | { kind: 'clubDistance'; clubId: string }
  | { kind: 'wind' }
  | { kind: 'slope' }
  | { kind: 'target' }
  | { kind: 'breakScore'; score: number }
  | { kind: 'area'; area: 'putting' | 'shortGame' | 'approach' | 'offTee' }
  | { kind: 'warmup' }
  | { kind: 'log' }
  | { kind: 'routine' }
  | { kind: 'reset' }
  | { kind: 'games' }
  | { kind: 'help' }

export interface CaddyAnswer {
  question: string
  text: string
  lines?: string[]
  /** Questions worth asking next, as taps. */
  follow?: string[]
}

/**
 * Anything that can answer a question about your game. The built-in one
 * reads the phone's data directly. A chat model added later must be given
 * only caddyContext(d): numbers about your game, with no locations, names
 * or dates. It should be off until you turn it on, say what it sends, and
 * never carry an API key in the app itself.
 */
export type CaddyBrain = (question: string, d: AppData, ctx?: CaddyContext) => Promise<CaddyAnswer>

/** The built-in caddy: keyword matching over your own data. */
export const localBrain: CaddyBrain = async (question, d, ctx) => askCaddy(question, d, ctx)

const MODE_LABEL: Record<HoleMode, string> = { attack: 'Attack', steady: 'Steady', safe: 'Play safe' }
const has = (s: string, words: string[]) => words.some((w) => new RegExp(`\\b${w}`).test(s))

/** Works out what's being asked. */
export function parseQuestion(text: string, d: AppData): Intent {
  const q = text.toLowerCase().replace(/[’']/g, '')
  const plain = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
  const words = ` ${plain(q)} `
  // Numbers, with any unit stuck to them: "150", "150y", "140 m". Feet, percents,
  // mph and hole counts aren't shot distances.
  const numbers = [...q.matchAll(/(?<![\d.])(\d{1,3})(?![\d.])\s*(yds?|yards?|y|meters?|metres?|m|ft|feet|foot|%|mph|holes?|putts?)?(?![a-z])/g)]
  const shotYards = numbers.filter((m) => !m[2] || /^(y|m)/.test(m[2])).map((m) => Number(m[1])).find((x) => x >= 10 && x <= 350)

  // A nine named with a hole number right after it: "How do I play Lakes 5?", "Lakes hole 5".
  for (const c of d.courses) {
    for (let n = 0; n < c.nines.length; n++) {
      const name = plain(c.nines[n].name)
      if (!name) continue
      const m = words.match(new RegExp(` ${name} (?:nine )?(?:hole |no |number )?(\\d{1,2}) `)) ?? words.match(new RegExp(` hole (\\d{1,2}) (?:on |at )?(?:the )?${name} `))
      const num = m ? Number(m[1]) : undefined
      if (num !== undefined && c.nines[n].holes.some((h) => h.number === num)) return { kind: 'hole', courseId: c.id, nine: n, hole: num }
    }
  }
  const holeNum = words.match(/ (?:hole (\d{1,2})|(\d{1,2})(?:st|nd|rd|th) hole) /)
  if (holeNum) return { kind: 'whichHole', hole: Number(holeNum[1] ?? holeNum[2]) }

  const brk = words.match(/ (?:break|shoot|under) (\d{2,3}) /)
  if (brk && Number(brk[1]) >= 60 && Number(brk[1]) <= 140) return { kind: 'breakScore', score: Number(brk[1]) }
  if (has(q, ['good score', 'target', 'should i shoot', 'net par', 'good round'])) return { kind: 'target' }
  // A shot distance wins over the other topics: "150 into the wind", "150 to a back right pin".
  if (shotYards !== undefined && !has(q, ['how far', 'average', 'handicap'])) return { kind: 'club', yards: shotYards }

  // Your Caddy Log: "What do I keep doing wrong?", "What does my log say?"
  if (has(q, ['caddy log', 'my log', 'my notes', 'keep doing', 'habit', 'mishit', 'topped', 'top it', 'topping', 'chunk', 'fat', 'shank'])) return { kind: 'log' }
  if (has(q, ['last round', 'debrief', 'how did i', 'yesterday', 'my last'])) return { kind: 'lastRound' }
  if (has(q, ['warm'])) return { kind: 'warmup' }
  if (has(q, ['practice game', 'game to', 'score to beat', 'scores to beat', 'games'])) return { kind: 'games' }
  if (has(q, ['bad hole', 'blow up', 'blew up', 'blow-up', 'reset', 'tilt', 'angry', 'frustrat', 'bounce back', 'big number'])) return { kind: 'reset' }
  if (has(q, ['routine', 'nerv', 'breath', 'calm', 'mental', 'pressure', 'anxious', 'tense'])) return { kind: 'routine' }
  if (has(q, ['should i hit driver', 'should i use driver', 'hit driver', 'driver or', 'leave driver', 'lay up off the tee'])) return { kind: 'area', area: 'offTee' }
  if (has(q, ['weak', 'worst', 'losing', 'lose', 'cost me', 'costing'])) return { kind: 'weakest' }
  if (has(q, ['practi', 'drill', 'work on', 'improve', 'range', 'get better', 'lower'])) return { kind: 'practice' }
  if (has(q, ['handicap', 'index', 'strokes do i get'])) return { kind: 'handicap' }
  if (has(q, ['putt', 'green reading', 'lag'])) return { kind: 'area', area: 'putting' }
  if (has(q, ['chip', 'pitch', 'short game', 'up and down', 'bunker', 'sand shot', 'greenside'])) return { kind: 'area', area: 'shortGame' }
  if (has(q, ['approach', 'iron play', 'greens in reg', 'gir'])) return { kind: 'area', area: 'approach' }
  if (has(q, ['wind', 'breeze', 'gust'])) return { kind: 'wind' }
  if (has(q, ['uphill', 'downhill', 'elevation', 'slope'])) return { kind: 'slope' }
  const club = clubInQuestion(q, d)
  if (club) return { kind: 'clubDistance', clubId: club.id }
  if (has(q, ['tee shot', 'fairway', 'off the tee', 'drive'])) return { kind: 'area', area: 'offTee' }
  if (has(q, ['miss', 'slic', 'hook', 'fade', 'draw', 'push', 'pull', 'left', 'right'])) return { kind: 'misses' }
  if (has(q, ['average', 'score', 'best round', 'shoot'])) return { kind: 'scoring' }
  if (has(q, ['distance', 'how far', 'carry', 'carries', 'yardage', 'bag', 'clubs'])) return { kind: 'distances' }
  return { kind: 'help' }
}

/** A club from your bag named in the question: "7 iron", "my driver", "sand wedge", "PW". */
function clubInQuestion(q: string, d: AppData): Club | undefined {
  const bag = d.bag.filter((c) => c.enabled)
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

/** Questions to offer as taps, using a hole from the course you play most. */
export function suggestedQuestions(d: AppData): string[] {
  const out = ['What club for 150?', 'What\u2019s my weakest area?']
  const course = homeCourse(d)
  if (course) {
    const nine = course.nines[0]
    const hole = nine?.holes.find((h) => h.tee) ?? nine?.holes[0]
    if (nine && hole) out.push(`How do I play ${nine.name} ${hole.number}?`)
  }
  out.push('What should I practice?', 'How did my last round go?', 'Where do I miss?')
  if (d.log.length) out.push('What does my Caddy Log say?')
  out.push('My distances', 'My handicap')
  return out
}

function homeCourse(d: AppData): Course | undefined {
  const plays = new Map<string, number>()
  for (const r of d.rounds) plays.set(r.courseId, (plays.get(r.courseId) ?? 0) + 1)
  return d.courses.slice().sort((a, b) => (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0))[0]
}

export function askCaddy(question: string, d: AppData, ctx: CaddyContext | undefined = undefined): CaddyAnswer {
  ctx ??= caddyContext(d)
  return answer(parseQuestion(question, d), question, d, ctx)
}

export function answer(intent: Intent, question: string, d: AppData, ctx: CaddyContext): CaddyAnswer {
  const units = d.settings.units
  const u = units === 'yards' ? 'yd' : 'm'
  const toUnits = (y: number) => (units === 'yards' ? Math.round(y) : Math.round(y * 0.9144))
  const fmt = (y: number) => `${toUnits(y)} ${u}`
  const reply = (text: string, lines?: string[], follow?: string[]): CaddyAnswer => ({ question, text, lines, follow })
  const noBag = 'Add your clubs and how far each one carries on the Game tab, and I can pick clubs for you.'

  switch (intent.kind) {
    case 'club': {
      // The number is in your units; the bag is in yards.
      const yards = units === 'yards' ? intent.yards : intent.yards / 0.9144
      // You come up short more than long: pick for a few yards more.
      const short = ctx.greens.depth === 'short'
      const advice = suggestClub(ctx.bag, short ? yards + 4 : yards)
      if (!advice) return reply(noBag)
      const lines: string[] = []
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
      lines.push('That\u2019s on flat ground with no wind. On the course, the Caddy tab adds the wind and the slope.')
      const label = advice.kind === 'between' && first && second ? `${first.name} or ${second.name}` : advice.label
      return reply(`${label} for ${intent.yards} ${u}.`, lines, ['My distances'])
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
        `Your practice plan below starts with ${a.title.toLowerCase()} (${a.minutes} min)${b ? `${c ? ', then' : ' and'} ${b.title.toLowerCase()} (${b.minutes})` : ''}${c ? ` and ${c.title.toLowerCase()} (${c.minutes})` : ''}.`,
        [`First drill: ${a.drills[0].name}. ${a.drills[0].how}`],
        ['What\u2019s my weakest area?'],
      )
    }
    case 'area': {
      const plan = practicePlan(practiceInput(ctx, fmt))
      const f = plan.all.find((x) => x.area === intent.area)
      const name = { putting: 'putting', shortGame: 'short game', approach: 'approach shots', offTee: 'tee shots' }[intent.area]
      const lines: string[] = []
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
      const course = homeCourse(d)
      const pars = course ? (course.nines.length >= 2 ? [0, 1] : [0, 0]).flatMap((n) => course.nines[n].holes) : []
      const par = pars.length === 18 ? pars.reduce((a, h) => a + h.par, 0) : 72
      const allowed = intent.score - 1 - par
      const lines: string[] = []
      if (allowed < 0) return reply(`${intent.score} is under par here. Keep doing what you\u2019re doing!`)
      if (allowed >= 18) {
        const doubles = allowed - 18
        lines.push(`To shoot ${intent.score - 1} on a par ${par}, you can bogey every hole${doubles ? ` and make ${doubles} double${doubles === 1 ? '' : 's'}` : ''}.`)
        if (course && pars.length === 18 && doubles > 0) {
          const hardest = pars.map((h, i) => ({ h, i })).filter((x) => x.h.handicap).sort((a, b) => a.h.handicap! - b.h.handicap!).slice(0, Math.min(doubles, 18))
          if (hardest.length) lines.push(`Take your doubles on the hardest holes: ${hardest.slice(0, 6).map((x) => `${course.nines[x.i < 9 ? 0 : course.nines.length >= 2 ? 1 : 0].name} ${x.h.number}`).join(', ')}${hardest.length > 6 ? ' and so on' : ''}.`)
        }
      } else {
        lines.push(`To shoot ${intent.score - 1} on a par ${par}, you need ${18 - allowed} pars and bogeys everywhere else.`)
      }
      lines.push('The rounds that get there have no triples: after a bad shot, get back to the fairway first. Avoid penalties, and two-putt from anywhere.')
      if (ctx.scoring.average) lines.push(`Your recent average is ${ctx.scoring.average}${ctx.scoring.best ? ` and your best is ${ctx.scoring.best}` : ''}.`)
      return reply(`Here\u2019s what breaking ${intent.score} takes.`, lines, ['What\u2019s my weakest area?'])
    }
    case 'whichHole': {
      const course = homeCourse(d)
      const names = course?.nines.map((n) => n.name).filter(Boolean) ?? []
      if (!course || !names.length) return reply('Add a course on the Play tab first, then ask about any of its holes.')
      const n = intent.hole ?? 1
      return reply(
        `Which nine? Name it with the hole, like \u201c${names[0]} ${n}\u201d.`,
        undefined,
        names.map((x) => `How do I play ${x} ${n}?`),
      )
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
    case 'help':
      return reply('I answer from your own rounds, shots and bag. Try one of these:', undefined, suggestedQuestions(d).slice(0, 5))
  }
}
