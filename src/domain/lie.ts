import { clubCode, isWedge } from './learning'
import type { BallLie, Club, Stance } from './types'

/**
 * How the lie changes the advice. Which clubs make sense from each lie is
 * common coaching sense for a mid or high handicapper. How much distance a
 * lie costs is never guessed: it's only counted once your own shots show it
 * (lieFactor in profile.ts).
 */

export const LIES: [BallLie, string][] = [
  ['tee', 'Tee'],
  ['fairway', 'Fairway'],
  ['lightRough', 'Light Rough'],
  ['deepRough', 'Deep Rough'],
  ['fairwayBunker', 'Fairway Bunker'],
  ['greensideBunker', 'Greenside Bunker'],
  ['recovery', 'Recovery'],
]
export const LIE_NAMES = Object.fromEntries(LIES) as Record<BallLie, string>

export const STANCES: [Stance, string][] = [
  ['up', 'Uphill'],
  ['down', 'Downhill'],
  ['above', 'Ball Above Feet'],
  ['below', 'Ball Below Feet'],
]
export const STANCE_NAMES = Object.fromEntries(STANCES) as Record<Stance, string>

export const isLie = (v: unknown): v is BallLie => typeof v === 'string' && Object.hasOwn(LIE_NAMES, v)
export const isStance = (v: unknown): v is Stance => typeof v === 'string' && Object.hasOwn(STANCE_NAMES, v)

/** "from deep rough", "off the tee". */
export function fromLie(lie: BallLie): string {
  switch (lie) {
    case 'tee': return 'off the tee'
    case 'fairway': return 'from the fairway'
    case 'recovery': return 'from trouble'
    case 'fairwayBunker': return 'from a fairway bunker'
    case 'greensideBunker': return 'from a greenside bunker'
    default: return `from ${LIE_NAMES[lie].toLowerCase()}`
  }
}

/** A normal full swing: these shots say how far the club really goes. */
export const isCleanLie = (lie: BallLie | undefined) => lie === undefined || lie === 'tee' || lie === 'fairway'

/** Past this, sand is a full shot, whatever the bunker is called. */
export const GREENSIDE_YARDS = 60

/** A "greenside" bunker a full shot away plays like a fairway bunker. */
export const playedLie = (lie: BallLie | undefined, yards: number | undefined): BallLie | undefined =>
  lie === 'greensideBunker' && yards !== undefined && yards > GREENSIDE_YARDS ? 'fairwayBunker' : lie

const ironNumber = (c: Club) => Number(/^(\d+)i$/.exec(clubCode(c.name))?.[1] ?? NaN)
const isDriver = (c: Club) => clubCode(c.name) === 'driver'

/** The clubs worth swinging from this lie. All of them when none would be left. */
export function clubsForLie(bag: Club[], lie: BallLie | undefined): Club[] {
  const from = (least: number) => (c: Club) => isWedge(c.name) || ironNumber(c) >= least
  const fits =
    lie === 'deepRough' ? from(7)
    : lie === 'fairwayBunker' ? from(6)
    : lie === 'fairway' || lie === 'lightRough' ? (c: Club) => !isDriver(c)
    : undefined
  if (!fits) return bag
  const left = bag.filter((c) => c.enabled && c.carry > 0 && fits(c))
  return left.length ? left : bag
}

/** The clubs for this spot. With no lie picked, a ball away from the tee is on the ground, so the driver stays in the bag. */
export const clubsHere = (bag: Club[], lie: BallLie | undefined, onTee: boolean): Club[] =>
  clubsForLie(bag, lie ?? (onTee ? undefined : 'fairway'))

/** The low runner for getting out from under trees: your 7 Iron, or the nearest iron to it. */
export function punchClub(bag: Club[]): Club | undefined {
  const irons = bag.filter((c) => c.enabled && c.carry > 0 && Number.isFinite(ironNumber(c)))
  return irons.sort((a, b) => Math.abs(ironNumber(a) - 7) - Math.abs(ironNumber(b) - 7))[0]
}

/** The club for a splash out of a greenside bunker: the sand wedge, or your next most lofted. */
export function sandClub(bag: Club[]): Club | undefined {
  const order = ['sw', 'lw', 'gw', 'pw']
  const at = (c: Club) => order.indexOf(clubCode(c.name))
  return bag.filter((c) => c.enabled && c.carry > 0 && at(c) >= 0).sort((a, b) => at(a) - at(b))[0]
}

/** What to do about the lie, in a sentence. None when it's a normal one. */
export function lieTip(lie: BallLie | undefined): string | undefined {
  switch (lie) {
    case 'lightRough': return 'From light rough the ball can come out lower and run more, so plan on some roll.'
    case 'deepRough': return 'From deep rough, get it back in play first. The ball often comes out short, so stick to a 7 Iron or a shorter club.'
    case 'fairwayBunker': return 'From a fairway bunker, clearing the lip comes first. Swing smoothly and hit the ball before the sand.'
    case 'greensideBunker': return 'Splash it out: open the face, hit the sand behind the ball, and keep swinging. Anywhere on the green is good.'
    case 'recovery': return 'Take your medicine: punch it low through the widest gap, back to the fairway.'
    default: return undefined
  }
}

/** What the slope does to the ball. Which way it curves depends on which side you swing from. */
export function stanceTip(stance: Stance | undefined): string | undefined {
  switch (stance) {
    case 'up': return 'Off an uphill lie the ball goes higher and shorter, so lean to the longer club.'
    case 'down': return 'Off a downhill lie the ball comes out lower and runs, so allow for roll.'
    case 'above': return 'With the ball above your feet it tends to go left (right if you swing left-handed). Grip down a little.'
    case 'below': return 'With the ball below your feet it tends to go right (left if you swing left-handed). Stay down through it.'
    default: return undefined
  }
}

/** Why you can't bank on your full number from here, or nothing from a good lie. */
export const lieDoubt = (lie: BallLie | undefined): string | undefined =>
  lie === 'deepRough' || lie === 'fairwayBunker' ? `you can't count on your full distance ${fromLie(lie)}` : undefined
