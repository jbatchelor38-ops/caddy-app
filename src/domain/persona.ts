import type { Persona, Settings } from './types'

/**
 * How the caddy talks. A style only adds a few words before or after what the
 * caddy says: it never changes, drops or rewrites a number, a club or a reason,
 * so the advice is the same whichever one you pick.
 */

export const PERSONAS: [Persona, string, string][] = [
  ['supportive', 'Supportive Caddy', 'Encouraging, and quick to move you past a bad one.'],
  ['analytical', 'Analytical Caddy', 'Leads with the facts and how they were worked out.'],
  ['tour', 'Tour Caddy', 'Short and calm: target, club, commit.'],
  ['buddy', 'Casual Golf Buddy', 'Relaxed, like a friend riding along in the cart.'],
  ['joker', 'Jokester', 'Keeps it light. The jokes are on golf, never on you.'],
]

/** Long enough for a nickname, short enough for the buttons. */
export const MAX_CADDY_NAME = 14
/** A name as typed, tidied up. Nothing left means no name. */
export const cleanCaddyName = (v: unknown): string | undefined =>
  typeof v === 'string' ? [...v.replace(/\s+/g, ' ').trim()].slice(0, MAX_CADDY_NAME).join('').trim() || undefined : undefined
/** What to call the caddy, when it stands on its own. */
export const caddyName = (s: Settings): string => s.caddyName ?? 'Caddy'
/** In a sentence: "Ask Lou", or "Ask your caddy". */
export const yourCaddy = (s: Settings, words = 'your caddy'): string => s.caddyName ?? words

export const isPersona = (v: unknown): v is Persona => PERSONAS.some(([p]) => p === v)

/** The call for a shot, an answer to a question, something I couldn't answer, a tip after trouble, or a good run. */
export type Moment = 'call' | 'answer' | 'unsure' | 'trouble' | 'good'

const SAY: Record<Persona, Record<Moment, { before?: string[]; after?: string[] }>> = {
  supportive: {
    call: { before: ['You\u2019ve got this one.', 'Nice and easy here.', 'I like this shot for you.'], after: ['Trust it.', 'Smooth swing.', 'Pick your spot and let it go.'] },
    answer: { before: ['Good question.', 'Happy to help with that.', 'Glad you asked.'] },
    unsure: { before: ['Help me out a little.'] },
    trouble: { before: ['It happens to everybody.', 'Shake it off, you\u2019re fine.'], after: ['I\u2019m with you.'] },
    good: { before: ['That\u2019s the stuff!', 'Love it.'] },
  },
  analytical: {
    call: { before: ['Here\u2019s how it works out.', 'Going by the numbers.'], after: ['That\u2019s what the numbers support.'] },
    answer: { before: ['Here\u2019s how it breaks down.', 'Working from the facts.'] },
    unsure: { before: ['I need a little more to go on.'] },
    trouble: { before: ['One hole is a small sample.'] },
    good: { before: ['That\u2019s a good stretch.'] },
  },
  tour: {
    call: { after: ['Commit.', 'One target, one swing.', 'Good number. Go.'] },
    answer: {},
    unsure: { before: ['Say again?'] },
    trouble: { before: ['It\u2019s done.', 'Next shot.'] },
    good: { before: ['Good.'] },
  },
  buddy: {
    call: { before: ['Alright, here\u2019s the play.', 'Okay, let\u2019s see what we\u2019ve got.'], after: ['Let it rip.', 'Swing easy, have fun.'] },
    answer: { before: ['Alright, here\u2019s the deal.', 'So, here\u2019s what I\u2019ve got.'] },
    unsure: { before: ['You lost me there, partner.'] },
    trouble: { before: ['Well, that one\u2019s behind us.', 'We\u2019ve all been there.'] },
    good: { before: ['Look at you go!', 'Now we\u2019re playing.'] },
  },
  joker: {
    call: {
      before: ['I\u2019d hit it myself, but they only let me carry the bag.', 'My lawyer says this is only a suggestion.', 'I asked the trees. They\u2019re no help.'],
      after: ['Loud enough to scare the geese.', 'Swing like nobody owes you money.', 'If it\u2019s perfect, it was my idea.'],
    },
    answer: { before: ['I was hoping you\u2019d ask. It\u2019s quiet in this phone.', 'Let me check my very official notes.'] },
    unsure: { before: ['I speak golf, not whatever that was.'] },
    trouble: { before: ['That hole was rude. We don\u2019t talk about it.', 'The scorecard has an eraser for a reason. Kidding.'], after: ['Onward.'] },
    good: { before: ['Who are you, and where\u2019s my golfer?', 'Act like you\u2019ve done this before.'] },
  },
}

/** The same words get the same line every time, so it doesn't flicker as the screen redraws. */
const pick = (from: string[] | undefined, key: string): string | undefined => {
  if (!from?.length) return undefined
  let h = 7
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return from[h % from.length]
}

/** What the caddy says around the words. `key` keeps the choice steady. */
export function manner(persona: Persona | undefined, moment: Moment, key: string): { before?: string; after?: string } {
  if (!persona) return {}
  const s = SAY[persona][moment]
  return { before: pick(s.before, key), after: pick(s.after, key) }
}

/** The words, unchanged, with the style around them. */
export function inStyle(persona: Persona | undefined, moment: Moment, text: string, key = text): string {
  const m = manner(persona, moment, key)
  return [m.before, text, m.after].filter(Boolean).join(' ')
}
