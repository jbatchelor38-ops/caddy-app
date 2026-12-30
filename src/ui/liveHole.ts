import { isPutter } from '../domain/bag'
import type { ClubAdvice } from '../domain/bag'
import { describeWind } from '../domain/playsLike'
import { hazardLabel } from '../domain/strategy'
import type { BallLie, Course, LngLat, Round } from '../domain/types'
import { greenSpot, trueMiddle, yardsBetween } from '../geo/geo'
import type { LiveHole, Tried } from '../state/askLive'
import type { AppData } from '../state/data'
import type { holeView } from '../state/round'
import type { useCaddy } from '../state/useCaddy'
import type { shotCall } from './shotCall'
import { planSentence } from './format'

/** "hit your 7 Iron", "lay up with your 5 Iron": words that finish "I'd ...". */
export function playWords(a: ClubAdvice, lie?: BallLie, own?: string): string {
  if (own && isPutter({ name: own })) return 'putt it'
  if (own) return `${a.kind === 'putt' ? 'chip it with' : 'hit'} your ${own}`
  const club = a.club ? `your ${a.club.name}` : ''
  if (a.kind === 'putt' || !club) return a.kind === 'putt' ? 'putt it, or chip if there\u2019s rough in the way' : a.label
  if (a.kind === 'pitch') return `${/^Splash/.test(a.label) ? 'splash it out' : /^Chip/.test(a.label) ? 'chip it' : 'pitch it'} with ${club}`
  if (a.kind === 'layup') return `${lie === 'recovery' ? 'punch out' : 'lay up'} with ${club}`
  return `hit ${club}`
}

/** Everything the caddy already worked out for this shot, for Ask Your Caddy. */
export function liveHole({ data, round, course, view, caddy, call, player, target }: {
  data: AppData
  round: Round
  course: Course
  view: ReturnType<typeof holeView>
  caddy: ReturnType<typeof useCaddy>
  call: ReturnType<typeof shotCall>
  player: LngLat | undefined
  target: LngLat | undefined
}): LiveHole {
  const { hole, idx, holes, nine } = view
  const { advice, chosen, picked, options, hazards, playsLike, lie, onTee, suited, ifLie, tryClub, tryLayup, rules } = caddy
  const blocked = rules ? call.why || undefined : call.waiting ? call.why || 'Add your clubs and how far each one carries on the Game tab, and I can pick clubs for you.' : undefined
  const to = (p?: LngLat) => (player && p && !blocked ? yardsBetween(player, p) : undefined)
  const tried = (t: ReturnType<typeof tryClub>): Tried | undefined => t && {
    club: t.club.name,
    approach: t.approach,
    carries: t.carries,
    toGreen: t.toGreen,
    leaves: t.leaves !== undefined && t.leaves >= 20 ? t.leaves : undefined,
    risk: t.risk.level,
    reasons: t.risk.why,
    finds: t.risk.finds,
    aim: planSentence(t.plan, data.settings.units, greenSpot(hole.green)),
    unsuited: t.unsuited,
  }
  const own = picked ? chosen?.name : undefined
  return {
    hole: idx + 1,
    name: `${nine.name} ${hole.number}`,
    par: hole.par,
    onTee,
    order: round.nineOrder.flatMap((n) => (course.nines[n]?.holes ?? []).map((h) => ({ courseId: course.id, nine: n, number: h.number }))),
    roundId: round.id,
    holes,
    scores: round.scores,
    goal: round.goal,
    blocked,
    tournament: rules,
    target: Boolean(target),
    to: { front: to(hole.green.front), middle: to(trueMiddle(hole.green)), back: to(hole.green.back), pin: to(round.pins?.[idx]), target: to(target) },
    playsLike: call.showPl?.playsLike,
    wind: data.settings.useWind && playsLike ? describeWind(playsLike) : undefined,
    call: advice && !blocked
      ? { play: playWords(advice, lie, own), club: chosen?.name, why: call.why, approach: advice.kind !== 'driver' && advice.kind !== 'layup', putt: advice.kind === 'putt' }
      : undefined,
    options: options.map((o) => ({ kind: o.kind, club: o.club.name, approach: o.approach, risk: o.risk.level, reasons: o.risk.why, why: o.why, leaves: o.leaves !== undefined && o.leaves >= 20 ? o.leaves : undefined })),
    hazards: hazards.map((h) => ({ kind: h.hazard.kind, label: hazardLabel(h), side: h.side, reach: h.reach, clear: h.clear, clearToday: h.clearPlays, alongside: h.alongside, spot: h.spot })),
    clubs: suited,
    lie,
    ifLie: (l) => {
      const x = ifLie(l)
      return { play: x.advice && playWords(x.advice, l), cost: x.cost }
    },
    tryClub: (name) => {
      const c = blocked ? undefined : data.bag.find((b) => b.enabled && b.carry > 0 && b.name === name)
      return c && tried(tryClub(c))
    },
    layUp: (leave) => (blocked ? undefined : tried(tryLayup(leave))),
  }
}
