import { isPutter } from '../domain/bag'
import { clubTip, statsForClub } from '../domain/learning'
import { lieTip, stanceTip } from '../domain/lie'
import { aimSide, makesNoDifference } from '../domain/playsLike'
import type { PlaysLike } from '../domain/playsLike'
import { lieFactorWords, realWorld } from '../domain/profile'
import type { Course, LngLat, Round, Units } from '../domain/types'
import { greenMiddle, greenSpot } from '../geo/geo'
import type { AppData } from '../state/data'
import { logAdvice } from '../state/log'
import type { holeView } from '../state/round'
import type { useCaddy } from '../state/useCaddy'
import type { GpsQuality } from '../state/useLocation'
import { inUnits, planSentence, unitShort } from './format'

/** Yards to aim right (+) or left (−) for the crosswind. */
function windAim(pl: PlaysLike | undefined): number {
  const side = pl ? aimSide(pl) : undefined
  return side && pl?.driftYards ? (side === 'right' ? pl.driftYards : -pl.driftYards) : 0
}

/** "Aim 6 yd right", capped so it never points far off at trouble. */
function aimText(yards: number, units: Units): string | undefined {
  const r = Math.round(yards)
  if (Math.abs(r) < 3) return undefined
  const side = r > 0 ? 'right' : 'left'
  if (Math.abs(r) >= 12) return `Aim well ${side}, at the ${side} edge of the green`
  return `Aim ${inUnits(Math.abs(r), units)} ${unitShort(units)} ${side}`
}

/** The caddy's call in words, the same on the Caddy tab and when you ask for it. */
export function shotCall({ data, view, course, round, caddy, target, hasFix, quality }: {
  data: AppData
  view: ReturnType<typeof holeView>
  course: Course
  round: Round | undefined
  caddy: ReturnType<typeof useCaddy>
  target: LngLat | undefined
  hasFix: boolean
  quality: GpsQuality
}) {
  const { hole, idx } = view
  const units = data.settings.units
  const d = (y: number) => `${inUnits(y, units)} ${unitShort(units)}`
  const { advice, yards, farAway, playsLike: pl, clubInWind, clubUp, clubUpReason, missing, learned, chosen, picked, lie, steadier, ball, lieCost, switched } = caddy
  const middle = greenMiddle(hole.green)
  const spot = greenSpot(hole.green)
  const good = quality === 'good'

  const yardsRounded = yards !== undefined ? Math.round(yards) : undefined
  // A plays-like that changes nothing isn't worth showing.
  const showPl = pl && !makesNoDifference(pl) ? pl : undefined
  // The club is picked for this: plays-like when known, else the straight distance.
  const pickYards = pl ? pl.playsLike : yardsRounded
  // Your usual miss with this club, from logged shots, plus the crosswind.
  const myStats = statsForClub(learned.stats, chosen)
  const odds = chosen ? realWorld(data.shots, chosen, myStats) : undefined
  const tip = clubTip(myStats, learned.greens, chosen?.name ?? '')
  const wAim = windAim(showPl)
  const aim = aimText(wAim + tip.aimYards, units)
  // The caddy's plan for the club in hand: where to aim, from your misses and the trouble.
  const plan = good ? caddy.plan : undefined
  const where = target ? 'your target' : `the ${spot}`
  // What your Caddy Log says: last time on this hole, and your habits with this club.
  const fromLog = round ? logAdvice(data, round, course, idx + 1, chosen?.name, d) : { lastTime: undefined, clubTip: undefined }
  const missingParts = [missing.wind && 'wind', missing.elevation && 'slope', missing.temperature && 'temperature'].filter(Boolean) as string[]

  const lieNote = lieTip(lie)
  const lieNotes = [lieNote, stanceTip(ball.stance), lie && lieCost && lieCost.factor < 1 ? lieFactorWords(lie, lieCost) : undefined].filter((t): t is string => Boolean(t))
  let why = ''
  if (!hasFix) why = 'Waiting for GPS.'
  else if (!good) why = 'GPS is weak, so the caddy is holding off until your position is sure.'
  else if (farAway) why = "You're not on this hole yet. The caddy picks a club once you're within reach of the green."
  else if (course.unplaced) why = "This course isn't on the map yet, so there are no yardages or club picks. Your score still counts."
  else if (!middle && !target) why = 'Map this green on the Hole tab, or tap a target, and the caddy will pick a club.'
  else if (advice) {
    const tips: string[] = []
    if (plan) tips.push(planSentence(plan, units, spot))
    if (plan?.warning) tips.push(plan.warning)
    if (!plan && aim && advice.kind !== 'putt' && advice.kind !== 'pitch' && advice.kind !== 'driver') {
      const why = [tip.aimYards && tip.reason ? tip.reason.replace(/^You miss/, 'you miss') : '', wAim ? 'the crosswind' : ''].filter(Boolean)
      tips.push(`${aim}${why.length ? ` (${why.join(', plus ')})` : ''}.`)
    }
    if (picked && chosen && isPutter(chosen)) tips.push(`Your pick, the ${chosen.name}: the safer play when the grass is short all the way to the green.`)
    else if (picked && chosen && advice.kind === 'putt') tips.push(`A little chip with your ${chosen.name}. Land it on the green and let it roll.`)
    else if (picked && chosen && advice.club)
      tips.push(`Your pick, the ${chosen.name}, carries ${d(chosen.carry)}. The caddy's call was the ${advice.club.name}.`)
    else if (lie === 'recovery' || (lie === 'greensideBunker' && advice.kind === 'pitch')) tips.push(`Use your ${advice.club?.name}.`)
    else if (advice.kind === 'putt') tips.push("You're right by the green. The putter is the safer play when the grass is short. Chip it if there's rough in the way.")
    else if (advice.kind === 'pitch') tips.push(`A soft pitch with your ${advice.club?.name}.`)
    else if (steadier) tips.unshift(`Your ${steadier.club.name} over the ${steadier.instead.name}: ${steadier.why}`)
    else if (switched) tips.unshift(switched.why)
    else if (advice.kind === 'layup' && lie && lieNote) {
      if (!plan) tips.push(`It's ${d(yards ?? 0)} to ${where}. Move it up with your ${advice.club?.name} and go from there.`)
    }
    else if (advice.kind === 'layup') tips.push(`It's ${d(yards ?? 0)} to ${where}, more than your longest club. Lay up with your ${advice.club?.name} to a spot you like.`)
    else if (advice.kind === 'driver' && plan) {
      if (plan.warning) tips.push('Or tap the map for a lay-up spot.')
    }
    else if (advice.kind === 'driver')
      tips.push(
        learned.teeMiss
          ? `Driver off the tee. You miss ${learned.teeMiss} more than ${learned.teeMiss === 'right' ? 'left' : 'right'} off the tee, so aim down the ${learned.teeMiss === 'right' ? 'left' : 'right'} side.`
          : 'Driver off the tee. Tap the map to see a club for a lay-up spot instead.',
      )
    else if (advice.kind === 'between' && advice.alternative)
      tips.push(
        clubUp
          ? clubUpReason === 'uphill'
            ? `Between your ${advice.alternative.name} and ${advice.club?.name}. Uphill, take the ${advice.club?.name}.`
            : clubUpReason === 'wind'
            ? `Between your ${advice.alternative.name} and ${advice.club?.name}. Into the wind, take the ${advice.club?.name} and swing easy.`
            : `Between your ${advice.alternative.name} and ${advice.club?.name}. You come up short more than long, so take the ${advice.club?.name}.`
          : `Between your ${advice.club?.name} and ${advice.alternative.name}. ${advice.club?.name} is closer.`,
      )
    else tips.push(`Your ${advice.club?.name} carries ${d(advice.club?.carry ?? 0)}.`)
    tips.unshift(...lieNotes)
    if (clubInWind) {
      const c = clubInWind
      tips.push(`${c.carries < c.club.carry ? 'Into' : 'With'} this wind your ${c.club.name} carries about ${d(c.carries)}, not ${d(c.club.carry)}.`)
    }
    if (showPl?.gustPlaysLike) tips.push(`In the gusts it plays up to ${d(showPl.gustPlaysLike)}: keep it low and wait for a lull.`)
    if (showPl?.strongWind) tips.push('Strong wind: these numbers are rough. Take at least one more club and hit it low.')
    if (fromLog.clubTip && advice.kind !== 'putt') tips.push(`From your Caddy Log: ${fromLog.clubTip}`)
    why = tips.join(' ')
  }

  // `waiting`: there's no call yet, and `why` says what's missing.
  return { yardsRounded, showPl, pickYards, myStats, odds, plan, fromLog, lieNote, missingParts, why, waiting: !advice || !good || Boolean(farAway) }
}
