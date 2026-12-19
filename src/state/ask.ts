import { suggestClub } from '../domain/bag'
import type { HoleMode } from '../domain/gameplan'
import { distanceSuggestions, insights, matchClub, realLateral, statsForClub } from '../domain/learning'
import { courseHandicap, roundRating } from '../domain/handicap'
import { HEAD_PCT_PER_MPH, STRONG_WIND_MPH, TAIL_PCT_PER_MPH } from '../domain/playsLike'
import { practicePlan } from '../domain/practice'
import { toParLabel } from '../domain/scoring'
import type { Club, Course } from '../domain/types'
import { caddyContext, practiceInput } from './caddyContext'
import type { CaddyContext } from './caddyContext'
import type { AppData } from './data'
import { planForCourse, roundDebrief, usualTee } from './plan'
import { tracking } from './tracking'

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
export type CaddyBrain = (question: string, d: AppData) => Promise<CaddyAnswer>

/** The built-in caddy: keyword matching over your own data. */
export const localBrain: CaddyBrain = async (question, d) => askCaddy(question, d)

const MODE_LABEL: Record<HoleMode, string> = { attack: 'Attack', steady: 'Steady', safe: 'Play safe' }
const has = (s: string, words: string[]) => words.some((w) => new RegExp(`\\b${w}`).test(s))

/** Works out what's being asked. */
export function parseQuestion(text: string, d: AppData): Intent {
  const q = text.toLowerCase().replace(/[’']/g, '')
  const nums = [...q.matchAll(/\b(\d{1,3})\b/g)].map((m) => Number(m[1]))

  // A nine named in the question: "How do I play Lakes 5?"
  const plain = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const words = ` ${plain(q).replace(/[^a-z0-9]+/g, ' ')} `
  for (const c of d.courses) {
    for (let n = 0; n < c.nines.length; n++) {
      const name = plain(c.nines[n].name).replace(/[^a-z0-9]+/g, ' ').trim()
      if (!name || !words.includes(` ${name} `)) continue
      const num = nums.find((x) => c.nines[n].holes.some((h) => h.number === x))
      if (num !== undefined) return { kind: 'hole', courseId: c.id, nine: n, hole: num }
      return { kind: 'whichHole' }
    }
  }
  if (has(q, ['hole'])) return { kind: 'whichHole', hole: nums.find((x) => x >= 1 && x <= 18) }

  if (has(q, ['last round', 'debrief', 'how did i', 'my round', 'today', 'yesterday'])) return { kind: 'lastRound' }
  if (has(q, ['weak', 'worst', 'losing', 'lose', 'cost me', 'costing'])) return { kind: 'weakest' }
  if (has(q, ['practi', 'drill', 'work on', 'improve', 'range', 'get better', 'lower'])) return { kind: 'practice' }
  if (has(q, ['good score', 'target', 'should i shoot', 'net par', 'good round'])) return { kind: 'target' }
  if (has(q, ['handicap', 'index', 'strokes do i get'])) return { kind: 'handicap' }
  const yards = nums.find((x) => x >= 10 && x <= 350)
  if (yards === undefined && has(q, ['wind', 'breeze', 'gust'])) return { kind: 'wind' }
  if (yards === undefined && has(q, ['uphill', 'downhill', 'elevation', 'slope'])) return { kind: 'slope' }
  const club = clubInQuestion(q, d)
  if (club) return { kind: 'clubDistance', clubId: club.id }
  if (has(q, ['miss', 'slice', 'hook', 'fade', 'draw', 'left', 'right'])) return { kind: 'misses' }
  if (has(q, ['average', 'score', 'break', 'best round', 'shoot'])) return { kind: 'scoring' }
  if (yards !== undefined) return { kind: 'club', yards }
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
  out.push('What should I practice?', 'How did my last round go?', 'Where do I miss?', 'My distances', 'My handicap')
  return out
}

function homeCourse(d: AppData): Course | undefined {
  const plays = new Map<string, number>()
  for (const r of d.rounds) plays.set(r.courseId, (plays.get(r.courseId) ?? 0) + 1)
  return d.courses.slice().sort((a, b) => (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0))[0]
}

export function askCaddy(question: string, d: AppData, ctx: CaddyContext = caddyContext(d)): CaddyAnswer {
  return answer(parseQuestion(question, d), question, d, ctx)
}

export function answer(intent: Intent, question: string, d: AppData, ctx: CaddyContext): CaddyAnswer {
  const units = d.settings.units
  const u = units === 'yards' ? 'yd' : 'm'
  const toUnits = (y: number) => (units === 'yards' ? Math.round(y) : Math.round(y * 0.9144))
  const fmt = (y: number) => `${toUnits(y)} ${u}`
  const reply = (text: string, lines?: string[], follow?: string[]): CaddyAnswer => ({ question, text, lines, follow })
  const noBag = 'Add your clubs and how far each one carries on the Bag tab, and I can pick clubs for you.'

  switch (intent.kind) {
    case 'club': {
      // The number is in your units; the bag is in yards.
      const yards = units === 'yards' ? intent.yards : intent.yards / 0.9144
      const advice = suggestClub(ctx.bag, yards)
      if (!advice) return reply(noBag)
      const lines: string[] = []
      for (const c of [advice.club, advice.alternative]) {
        if (!c) continue
        const s = statsForClub(ctx.clubs, c)
        lines.push(`Your ${c.name} carries ${fmt(c.carry)} in your bag${s && s.count >= 5 ? `; your logged shots go about ${fmt(s.middle)} with roll` : ''}.`)
      }
      if (advice.kind === 'between') {
        lines.push(ctx.greens.depth === 'short'
          ? 'Between clubs: most of your missed greens are short, so take the longer one unless it\u2019s downwind or downhill.'
          : 'Between clubs: the longer one into the wind or uphill, the shorter one downwind or downhill.')
      }
      lines.push('That\u2019s on flat ground with no wind. On the course, the Caddy tab adds the wind and the slope.')
      return reply(`${advice.label} for ${intent.yards} ${u}.`, lines, ['My distances'])
    }
    case 'weakest':
    case 'practice': {
      const plan = practicePlan(practiceInput(ctx))
      if (!plan.focus.length) return reply(plan.basis, undefined, ['My handicap'])
      if (intent.kind === 'weakest') {
        const f = plan.focus[0]
        return reply(
          `${f.title}. ${f.why}`,
          [
            ...(f.strokes !== undefined && f.strokes > 0 ? [`That\u2019s roughly ${f.strokes} strokes a round.`] : []),
            `Try this: ${f.drills[0].name}. ${f.drills[0].how}`,
          ],
          ['What should I practice?'],
        )
      }
      return reply(
        'Here\u2019s an hour that goes where your strokes go:',
        plan.focus.map((f) => `${f.title}, ${f.minutes} min: ${f.drills[0].name}. ${f.drills[0].how}`),
        ['What\u2019s my weakest area?'],
      )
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
      return reply('Your carries, from the Bag tab:', lines, ['What club for 150?'])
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
      const h = d.history.slice().sort((a, b) => b.at - a.at)[0]
      if (r && (!h || r.startedAt >= h.at)) {
        const course = d.courses.find((c) => c.id === r.courseId)
        const db = roundDebrief(d, r, course)
        if (!db.played) return reply('Your last round has no scores entered.')
        const lines = [
          ...(db.target !== undefined ? [`Your target was ${db.target}: ${db.strokes - db.target === 0 ? 'right on it' : `${Math.abs(db.strokes - db.target)} ${db.strokes > db.target ? 'over' : 'under'}`}.`] : []),
          ...db.leaks.map((l) => l.detail),
          ...(db.practice ? [`To work on: ${db.practice}`] : []),
        ]
        return reply(`${db.strokes} (${toParLabel(db.strokes, db.par)}) at ${r.courseName}, ${new Date(r.startedAt).toLocaleDateString()}.`, lines, ['What should I practice?'])
      }
      if (h) {
        const parts = [
          h.putts !== undefined ? `${h.putts} putts` : '',
          h.fairways?.tracked ? `${h.fairways.hit} of ${h.fairways.tracked} fairways` : '',
          h.greens?.tracked ? `${h.greens.hit} of ${h.greens.tracked} greens` : '',
        ].filter(Boolean)
        return reply(
          `${h.strokes}${h.toPar !== undefined ? ` (${h.toPar > 0 ? '+' : ''}${h.toPar})` : ''} at ${h.courseName}, ${new Date(h.at).toLocaleDateString()}, from 18Birdies.`,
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
        if (sugg) lines.push(`Your shots say it carries nearer ${fmt(sugg.yards)}. Check them on the Bag tab before you change it.`)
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
    case 'help':
      return reply('I answer from your own rounds, shots and bag. Try one of these:', undefined, suggestedQuestions(d).slice(0, 5))
  }
}
