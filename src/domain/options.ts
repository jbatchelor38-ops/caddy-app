import type { LandingArea } from './landing'
import { MIN_PROFILE_SHOTS, isRisky, riskWords } from './profile'
import type { RealWorld } from './profile'
import { HALF_WEDGE_YARDS } from './gameplan'
import { HAZARD_NAMES, isPenalty, layupClub, margin, rollYards } from './strategy'
import type { HazardRead, ShotPlan } from './strategy'
import type { Club, HazardKind } from './types'

/**
 * Up to three ways to play the shot: safe, the caddy's call, and attack.
 * Risk is a word, never a percentage or an expected score: there's no tested
 * model behind such a number yet. It comes from the trouble that's mapped,
 * the likely landing area, and how often you mishit the club.
 */

export type Risk = 'low' | 'some' | 'high'
export type OptionKind = 'safe' | 'recommended' | 'attack'
export const OPTION_NAMES: Record<OptionKind, string> = { safe: 'Play Safe', recommended: 'Recommended', attack: 'Attack' }
export const RISK_NAMES: Record<Risk, string> = { low: 'Low Risk', some: 'Some Risk', high: 'High Risk' }
const RANK: Record<Risk, number> = { low: 0, some: 1, high: 2 }

/** One club, planned and measured for today. */
export interface Look {
  club: Club
  /** Aimed at the green, not at a landing spot. */
  approach: boolean
  plan: ShotPlan
  area: LandingArea
  /** Trouble along the line this shot is aimed down, in real yards. */
  reads: HazardRead[]
  /** What the club carries today: wind, air, slope and lie counted. */
  carries: number
  odds?: RealWorld
}

export interface ShotRisk {
  level: Risk
  /** Why, worst first, in words that follow the club's name or stand alone. */
  why: string[]
  /** It would land or run into water or OB: never a sensible gamble. */
  finds: boolean
  /** The worst of it is water or OB across the way, which a lay-up avoids. */
  across?: HazardRead
}

export interface ShotOption extends Look {
  kind: OptionKind
  risk: ShotRisk
  /** Water or OB this shot has to fly, and the yards it takes. */
  mustCarry?: { hazard: HazardKind; yards: number }
  /** About what's left to the green afterwards. */
  leaves?: number
  why: string
}

/** Enough results, and enough poor ones to be careful over trouble, though not to give up on the club. */
const shaky = (o: RealWorld | undefined) => Boolean(o && o.shots >= MIN_PROFILE_SHOTS && o.rate >= 0.25)
const word = (k: HazardKind) => HAZARD_NAMES[k].toLowerCase()

export function shotRisk(look: Look, toGreen: number, fmt: (y: number) => string, doubt?: string): ShotRisk {
  const { club, area, reads, carries, odds, plan } = look
  const found: { level: Risk; why: string; across?: HazardRead; finds?: boolean }[] = []
  const add = (level: Risk, why: string, across?: HazardRead, finds = false) => found.push({ level, why, across, finds })
  const far = area.along + area.depth
  for (const r of reads) {
    const k = r.hazard.kind
    const costly = isPenalty(k)
    if (r.side === 'across') {
      if (far < r.reach) continue
      // Past the green it's only the overhit one that finds it, and a lay-up is no cure.
      const beyond = look.approach && r.nearAlong >= toGreen - 3
      if (beyond) {
        if (costly && carries < r.clear) add('some', `there's ${word(k)} past the green`)
        continue
      }
      const spare = Math.round(carries - r.clear)
      if (spare < 0) {
        const reaches = area.along >= r.reach - margin(k)
        if (costly) add(reaches ? 'high' : 'some', reaches ? `it finds the ${word(k)}` : `a long one could run into the ${word(k)}`, r, reaches)
        else if (reaches) add('some', `the ${word(k)} in front is in play`)
        continue
      }
      if (!costly) continue
      if (spare < margin(k)) add('high', `it only just clears the ${word(k)}`, r)
      else if (odds && isRisky(odds)) add('high', `${riskWords(odds, club.name)}, and it has to clear ${word(k)}`, r)
      else if (doubt) add(spare < carries * 0.2 ? 'high' : 'some', `it has to clear ${word(k)}, and ${doubt}`, r)
      else if (odds && shaky(odds)) add('some', `it has to clear ${word(k)}, and ${riskWords(odds, club.name)}`, r)
      else if (spare < 20) add('some', `it clears the ${word(k)} by about ${fmt(spare)}`, r)
      continue
    }
    if (r.nearAlong > far || r.farAlong < area.along - area.depth) continue
    // Yards from the middle of the landing area to the trouble's edge.
    const middle = plan.shift + area.across
    const gap = r.side === 'right' ? r.offLine - middle : middle - r.offLine
    if (gap >= area.width) continue
    const deep = gap < area.width / 2
    // Only your own pattern can call side trouble a high risk. A guess can't.
    if (costly) add(deep && area.source === 'yours' ? 'high' : 'some', `the ${word(k)} ${r.side} is within your likely landing area`)
    else if (deep) add('some', `the ${word(k)} ${r.side} ${k === 'trees' ? 'are' : 'is'} within your likely landing area`)
  }
  if (!found.length && odds && isRisky(odds)) add('some', riskWords(odds, club.name))
  found.sort((a, b) => RANK[b.level] - RANK[a.level])
  const top = found[0]
  return {
    level: top?.level ?? 'low',
    why: [...new Set(found.map((f) => f.why))],
    finds: found.some((f) => f.finds),
    across: found.find((f) => f.across && f.level === top?.level)?.across,
  }
}

export interface OptionsInput {
  /** The caddy's first pick, and whether the green is in reach with it. */
  pick: Club
  approach: boolean
  toGreen: number
  /** Clubs that suit the lie. */
  bag: Club[]
  look: (club: Club, approach: boolean) => Look | undefined
  /** On the tee of a par 3: there's no laying up. */
  par3Tee?: boolean
  onTee?: boolean
  /** The distance you like to have left, and whether you chose it yourself. */
  prefer?: number
  preferSet?: boolean
  /** Why the lie can't be counted on. */
  doubt?: string
  /** Why the pick already isn't your longest club. */
  steadierWhy?: string
  fmt: (y: number) => string
}

/** Shorter than this, a lay-up isn't worth a stroke. */
const LAYUP_FROM_YARDS = 140
/** A safer club has to be at least this much shorter to be a different shot. */
const SHORTER_BY = 8

export function shotOptions(p: OptionsInput): ShotOption[] {
  const first = p.look(p.pick, p.approach)
  if (!first) return []
  const risk = (l: Look) => shotRisk(l, p.toGreen, p.fmt, p.doubt)
  type Play = { l: Look; r: ShotRisk; why?: string }
  const play = (l: Look, why?: string): Play => ({ l, r: risk(l), why })
  const lower = (a: Play, b: Play) => RANK[a.r.level] < RANK[b.r.level]
  const leaves = (l: Look) => (l.approach || !l.plan.exact ? undefined : l.plan.leaves)
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

  let rec = play(first, p.steadierWhy)
  let safe: Play | undefined
  let attack: Play | undefined

  /** Lay up short of the trouble across the way. */
  const short = (from: Play): Play | undefined => {
    const r = from.r.across
    const club = r && layupClub(p.bag, from.l.club, r.reach - margin(r.hazard.kind), p.approach ? p.toGreen : undefined, p.prefer)
    const l = club && club.carry >= 60 ? p.look(club, false) : undefined
    if (!l) return undefined
    const out = play(l)
    out.why = `Short of the ${word(r!.hazard.kind)}, so it's out of play.`
    return lower(out, from) ? out : undefined
  }

  if (p.approach) {
    // A longer club that carries the trouble beats one that doesn't.
    const more = !p.doubt && first.plan.more ? p.look(first.plan.more, true) : undefined
    if (more) {
      const up = play(more, `Your ${p.pick.name} is closer to the distance, but the ${more.club.name} clears the ${word(rec.r.across?.hazard.kind ?? 'bunker')}.`)
      if (lower(up, rec)) rec = up
    }
    const lay = !p.par3Tee && p.toGreen >= LAYUP_FROM_YARDS ? short(rec) : undefined
    if (lay && rec.r.level === 'high') {
      const go = rec
      rec = { ...lay, why: `Laying up beats going for it: ${go.r.why[0]}.` }
      // Worth offering only when a good one gets there.
      if (!go.r.finds && !p.doubt) attack = { ...go, why: 'A good strike gets you to the green in one less shot.' }
    } else if (lay) safe = lay
  } else {
    const finish = p.toGreen - p.pick.carry - rollYards(p.pick)
    // An awkward half shot: off the tee, or anywhere once you've said what distance you like.
    if (first.plan.exact && finish < HALF_WEDGE_YARDS && p.toGreen > 150 && (p.onTee || p.preferSet)) {
      const club = layupClub(p.bag, p.pick, p.toGreen - HALF_WEDGE_YARDS, p.toGreen, p.prefer)
      const l = club && p.look(club, false)
      if (l) {
        const lay = play(l, `Your ${p.pick.name} leaves an awkward half shot, so this leaves a fuller one.`)
        if (RANK[lay.r.level] <= RANK[rec.r.level]) {
          if (!rec.r.finds) attack = { ...rec, why: 'Gets you as close to the green as you can, for a short shot in.' }
          rec = lay
        }
      }
    }
    if (rec.r.level === 'high' && first.plan.exact) {
      const lay = short(rec)
      if (lay) {
        if (!attack && !rec.r.finds) attack = { ...rec, why: `A good strike clears the ${word(rec.r.across!.hazard.kind)} and leaves a shorter shot.` }
        rec = { ...lay, why: `Your ${lay.l.club.name} over the ${rec.l.club.name}: ${rec.r.why[0]}.` }
      }
    }
    // The longest club that suits the lie, when it isn't the call already.
    if (!attack) {
      const longest = p.bag.filter((c) => c.enabled && c.carry > rec.l.club.carry).sort((a, b) => b.carry - a.carry)[0]
      const l = longest && p.look(longest, false)
      const big = l && play(l, `About ${p.fmt(l.area.along - rec.l.area.along)} farther with a good strike.`)
      if (big && !big.r.finds) attack = big
    }
    // The longest club that's clearly safer.
    if (rec.r.level !== 'low') {
      const down = p.bag
        .filter((c) => c.enabled && c.carry <= rec.l.club.carry - SHORTER_BY && c.carry >= Math.max(100, rec.l.club.carry * 0.6))
        .sort((a, b) => b.carry - a.carry)
      for (const c of down) {
        const l = p.look(c, false)
        const s = l && play(l)
        if (!s || !lower(s, rec)) continue
        safe = { ...s, why: `Gives up about ${p.fmt(rec.l.area.along - s.l.area.along)} to stay out of trouble: with your ${rec.l.club.name}, ${rec.r.why[0]}.` }
        break
      }
      // Nothing that long avoids it: the club that stops short of the water.
      if (!safe && rec.r.across) safe = short(rec)
    }
  }

  const option = (kind: OptionKind, x: Play): ShotOption => {
    const over = x.l.reads
      .filter((r) => r.side === 'across' && isPenalty(r.hazard.kind) && x.l.carries >= r.clear && (!x.l.approach || r.nearAlong < p.toGreen - 3))
      .sort((a, b) => b.clear - a.clear)[0]
    return {
      ...x.l,
      kind,
      risk: x.r,
      mustCarry: over && { hazard: over.hazard.kind, yards: Math.round(over.clear) },
      leaves: leaves(x.l),
      why: cap(x.why ?? (x.l.approach ? `It's the closest club to the distance.` : `It's the most distance you can count on from here.`)),
    }
  }
  const out = [safe && option('safe', safe), option('recommended', rec), attack && option('attack', attack)].filter((o): o is ShotOption => Boolean(o))
  return out
}
