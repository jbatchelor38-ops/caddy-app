import { suggestClub } from '../domain/bag'
import type { HoleMode } from '../domain/gameplan'
import { insights, statsForClub } from '../domain/learning'
import { practicePlan } from '../domain/practice'
import { toParLabel } from '../domain/scoring'
import type { Course } from '../domain/types'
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
  | { kind: 'help' }

export interface CaddyAnswer {
  question: string
  text: string
  lines?: string[]
  /** Questions worth asking next, as taps. */
  follow?: string[]
}

/** Anything that can answer a question about your game. */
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
  for (const c of d.courses) {
    for (let n = 0; n < c.nines.length; n++) {
      const name = c.nines[n].name.toLowerCase()
      if (!name || !new RegExp(`\\b${name.replace(/[^a-z0-9 ]/g, '')}\\b`).test(q)) continue
      const num = nums.find((x) => c.nines[n].holes.some((h) => h.number === x))
      if (num !== undefined) return { kind: 'hole', courseId: c.id, nine: n, hole: num }
      return { kind: 'whichHole' }
    }
  }
  if (has(q, ['hole'])) return { kind: 'whichHole', hole: nums.find((x) => x >= 1 && x <= 18) }

  if (has(q, ['last round', 'debrief', 'how did i', 'my round', 'today', 'yesterday'])) return { kind: 'lastRound' }
  if (has(q, ['weak', 'worst', 'losing', 'lose', 'cost me', 'costing'])) return { kind: 'weakest' }
  if (has(q, ['practi', 'drill', 'work on', 'improve', 'range', 'get better', 'lower'])) return { kind: 'practice' }
  if (has(q, ['handicap', 'index', 'strokes do i get'])) return { kind: 'handicap' }
  if (has(q, ['miss', 'slice', 'hook', 'fade', 'draw', 'left', 'right'])) return { kind: 'misses' }
  if (has(q, ['average', 'score', 'break', 'best round', 'shoot'])) return { kind: 'scoring' }
  const yards = nums.find((x) => x >= 10 && x <= 350)
  if (yards !== undefined) return { kind: 'club', yards }
  if (has(q, ['distance', 'how far', 'carry', 'carries', 'yardage', 'bag', 'clubs'])) return { kind: 'distances' }
  return { kind: 'help' }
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
    case 'help':
      return reply('I answer from your own rounds, shots and bag. Try one of these:', undefined, suggestedQuestions(d).slice(0, 5))
  }
}
