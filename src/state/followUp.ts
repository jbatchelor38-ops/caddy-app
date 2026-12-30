import { clubIn, liesIn, plainWords } from '../domain/spoken'
import type { Intent } from './ask'
import type { LiveHole } from './askLive'
import type { AppData } from './data'

/**
 * What a follow-up means, going by the last answer: "what if I lay up?",
 * "why?", "and the back?", "what about the 6 iron?". It only works out what's
 * being asked. The answer comes from the same places as any other, worked out
 * again for where you are now, so an old number is never repeated.
 */

const LEAD = /^(?:(?:and|ok|okay|so|but|well|then|alright|all right|um|uh|hey|caddy|caddie|yeah|hmm|now|actually) )+/
const WHAT_ABOUT = '(?:what about|how about|why not|what if (?:its|it is|it was|i use|i used|i hit|i take|i took|i go(?: with)?|i went(?: with)?|i play|im|i am)?|and|or|what)'
/** Answers about the shot in front of you. */
const SHOT = new Set<Intent['kind']>(['now', 'goForIt', 'safest', 'lie', 'hazard', 'yardage', 'withClub', 'layUp', 'wind'])

const tidy = (text: string) => plainWords(text).replace(LEAD, '').replace(/ (?:then|instead|though|please|caddy|caddie)$/, '')

/** "That's all", "thanks": done talking. */
export const wantsOut = (text: string): boolean =>
  /^(?:(?:no|ok|okay|great|perfect|got it|alright|cool|nice) )*(?:(?:thanks|thank you)(?: (?:caddy|caddie|a lot|so much|man|buddy))?|thats (?:all|it|everything|enough|good)(?: (?:for now|thanks|thank you))?|(?:im|i am|all|were) (?:done|good|set)(?: (?:thanks|thank you))?|(?:good)?bye|got it|stop listening|be quiet|nothing(?: else)?|end (?:the )?conversation)$/.test(plainWords(text))

/** The club the last answer was about. */
function clubOf(before: Intent, d: AppData, live: LiveHole | undefined): string | undefined {
  const named = (n: string | undefined) => (n ? d.bag.find((c) => c.name === n)?.id : undefined)
  switch (before.kind) {
    case 'withClub': return before.clubId ?? named(live?.call?.club)
    case 'clubDistance': return before.clubId
    case 'layUp': return named(live?.layUp?.(before.leave)?.club)
    case 'safest': return named((live?.options.find((o) => o.kind === 'safe') ?? live?.options.find((o) => o.kind === 'recommended'))?.club)
    default: return named(live?.call?.club)
  }
}

/** A distance to have left: "lay up to 100". Not a club's number. */
const yardsIn = (q: string): number | undefined => {
  const m = [...q.matchAll(/\b(\d{2,3})\b(?! ?(?:degrees?|wedge|iron|hybrid|wood|feet|foot|ft|percent|mph|holes?))/g)].map((x) => Number(x[1])).find((n) => n >= 20 && n <= 350)
  return m
}

/** Nothing when it stands on its own, or can't be placed. */
export function followUp(text: string, d: AppData, live?: LiveHole, before?: Intent): Intent | undefined {
  const q = tidy(text)
  if (!q) return undefined
  const is = (re: RegExp) => re.test(q)
  const club = clubIn(q, d.bag)
  const yards = yardsIn(q)
  const units = (y: number) => (d.settings.units === 'yards' ? y : y / 0.9144)

  // These need no last answer, only a shot to talk about.
  if (live) {
    if (is(/\b(?:if|about) (?:i )?(?:just )?(?:lay|laid|laying) ?up\b|^(?:lay|laying) ?up(?: (?:to|at|with|short)\b.*)?$|\b(?:lay|laying) ?up to \d/) && !club) return { kind: 'layUp', ...(yards ? { leave: units(yards) } : {}) }
    if (is(/^where (?:should|do|would|can) i (?:aim|be aiming)\b|^whats (?:my|the) (?:aim|line)\b/)) return { kind: 'withClub', focus: 'aim' }
    if (live.tryClub && club && !yards && is(/^(?:should|could|can|would|do) i (?:just )?(?:hit|use|play|take|go with|get there with|reach (?:it|the green) with)\b|^what if i\b|^(?:would|will|does|is) (?:my |the |a |it )?.*\b(?:work|enough|get there|too much)\b/) && !(live.onTee && !before && /driver/i.test(club.name))) {
      return { kind: 'withClub', clubId: club.id }
    }
  }
  if (!before) return undefined
  // Back to what was really asked, however many times you've said "again".
  const of = before.kind === 'more' || before.kind === 'again' ? before.of : before
  if (of.kind === 'help') return undefined

  if (is(/^(?:(?:please )?(?:say|repeat|tell me) (?:that|it)(?: one more time| again)?|repeat|again|one more time|say again|come again|pardon(?: me)?|sorry what|what was that(?: again)?|what did you say|didnt (?:hear|catch) that|i didnt (?:hear|catch) (?:that|you))$/)) return { kind: 'again', of }
  if (is(/^(?:(?:but )?why(?: is that| not| that(?: one)?| so| do you (?:say|think) (?:that|so)| would i do that)?|how come|(?:tell|give) me more|more|go on|keep going|say more|explain(?: that| it| why)?|what else|anything else|the rest|whats the reason(?:ing)?|what makes you say that|are you sure|you sure)$/)) return { kind: 'more', of }

  const about = is(new RegExp(`^${WHAT_ABOUT}\\b`)) || q.split(' ').length <= 4
  const shot = SHOT.has(of.kind) || of.kind === 'club'

  // One part of the green, or the trouble: "and the back?", "what about the water?"
  // "And the back" can be heard as "on the back".
  const spot = new RegExp(`^(?:(?:${WHAT_ABOUT}|on|in|at) )?(?:(?:how far )?(?:to|is) )?(?:the |my )?(front|middle|center|back|pin|flag|target)(?: (?:edge|of the green))?$`).exec(q)?.[1]
  if (spot && live && shot) return { kind: 'yardage', to: spot === 'center' ? 'middle' : spot === 'flag' ? 'pin' : (spot as 'front' | 'middle' | 'back' | 'pin' | 'target') }
  const trouble = new RegExp(`^(?:${WHAT_ABOUT} )?(?:the |that |any )?(water|creek|pond|lake|bunkers?|sand|traps?|trees|woods|out of bounds|ob)$`).exec(q)?.[1]
  if (trouble && live && shot) return { kind: 'hazard', hazard: /^(?:bunk|sand|trap)/.test(trouble) ? 'bunker' : /^(?:tree|wood)/.test(trouble) ? 'trees' : /^o/.test(trouble) ? 'ob' : 'water' }
  if (of.kind === 'hazard' && live && is(/^(?:can|could|will|would|do) i (?:carry|clear|reach|get over|make) (?:it|that)$/)) return of

  // The same question with another distance or lie.
  if (of.kind === 'club' && about) {
    const lies = liesIn(q)
    if ((yards || lies.length) && !club) return { ...of, ...(yards ? { yards } : {}), ...(lies.length ? { lies } : {}) }
  }
  if (yards && !club && shot && about && !is(/\b(?:shoot|break|score)\b/)) return { kind: 'club', yards }
  if (live && shot && about && !club) {
    const lies = liesIn(q)
    if (lies.length && is(new RegExp(`^${WHAT_ABOUT}\\b`))) return { kind: 'lie', lies }
  }

  // Another club, or something else about the one just named.
  if (club && about && !yards) {
    if (live?.tryClub && SHOT.has(of.kind)) return { kind: 'withClub', clubId: club.id }
    return { kind: 'clubDistance', clubId: club.id }
  }
  const same = SHOT.has(of.kind) || of.kind === 'clubDistance' ? clubOf(of, d, live) : undefined
  if (live && SHOT.has(of.kind) && of.kind !== 'yardage' && of.kind !== 'wind') {
    const focus = is(/^(?:what|how much|how far) (?:does|will|would) (?:that|it) leave(?: me)?(?: with)?$|^whats (?:that|it) leave(?: me)?$|^what(?: will| would| do)? i have left(?: after that)?$|^how far (?:is|would be) (?:that )?left$/) ? 'leaves' as const
      : is(/^(?:is (?:that|it) (?:safe|risky|smart|a good idea)|how risky(?: is (?:that|it))?|whats the (?:risk|danger|catch|worst that can happen)|what could go wrong|what if i miss(?: it)?)$/) ? 'risk' as const
      : undefined
    if (focus) return of.kind === 'layUp' ? { ...of, focus } : { kind: 'withClub', ...(same ? { clubId: same } : {}), focus }
  }
  if (live && shot && is(/^(?:(?:give me |what about |is there )?(?:something|anything|a) (?:safer|less risky)(?: (?:play|option|shot|club|choice))?|(?:thats |its )?too risky|safer|play (?:it )?safe)$/)) return { kind: 'safest' }
  if (same && is(/^how far (?:do i (?:hit|carry) (?:it|that|that one|that club)|does (?:it|that|that one) (?:go|carry))$/)) return { kind: 'clubDistance', clubId: same }

  // The hole after the one you asked about, or your history on it.
  if (of.kind === 'hole' || (of.kind === 'holeHistory' && of.at)) {
    const at = of.kind === 'hole' ? of : of.at!
    const holes = d.courses.find((c) => c.id === at.courseId)?.nines[at.nine]?.holes.map((h) => h.number) ?? []
    const go = (hole: number): Intent | undefined => (!holes.includes(hole) ? undefined : of.kind === 'hole' ? { ...of, hole } : { kind: 'holeHistory', at: { ...at, hole } })
    if (is(new RegExp(`^(?:${WHAT_ABOUT} )?(?:the )?(?:next|following) (?:one|hole)$|^next$`))) return go(at.hole + 1)
    const n = new RegExp(`^(?:${WHAT_ABOUT} )?(?:hole |number )(\\d{1,2})$`).exec(q)
    if (n) return go(Number(n[1]))
    if (is(/^how (?:have|do|did) i (?:usually )?(?:played?|done?) (?:it|there|that hole)(?: before| usually| last time)?$|^have i played (?:it|there|that hole)(?: before)?$/) && is(/\b(?:have|did|usually|before)\b/)) return { kind: 'holeHistory', at: { courseId: at.courseId, nine: at.nine, hole: at.hole } }
    if (is(/^how (?:do|should) i play (?:it|that hole|that)$/)) return { kind: 'hole', courseId: at.courseId, nine: at.nine, hole: at.hole }
  }
  return undefined
}
