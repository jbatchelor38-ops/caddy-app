import { chipClub, isPutter, withPutter } from '../domain/bag'
import { canPutt } from '../domain/green'
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { BallLie, Club, Hole, LngLat, Stance } from '../domain/types'
import { atTee } from '../domain/tee'
import { bearingBetween, greenMiddle, yardsBetween } from '../geo/geo'
import { elevationKey, elevations } from '../platform/elevation'
import { useLive } from './live'
import { clubStats, fairwayCounts, missDepth, missSide, realLateral, statsForClub } from '../domain/learning'
import { aimSide, playsLike } from '../domain/playsLike'
import { HALF_WEDGE_YARDS } from '../domain/gameplan'
import { alongAcross, hazardsInPlay, layupClub, planShot, troubleLong } from '../domain/strategy'
import type { HazardRead } from '../domain/strategy'
import { favoriteDistance } from '../domain/favorite'
import { landingArea, landingRing } from '../domain/landing'
import { shotOptions, shotRisk } from '../domain/options'
import type { Look, ShotOption } from '../domain/options'
import { clubsHere, lieDoubt } from '../domain/lie'
import { greensPlayed } from './greens'
import { countedHistory } from './imported'
import { caddyAdvice, holeView, PLAYS_LIKE_MIN_YARDS } from './round'
import { useStore } from './store'
import { tournamentOn } from '../domain/tournament'
import { isRisky, lieFactor, lieFactorWords, realWorld, riskWords, steadierClub } from '../domain/profile'
import { ballKey, ballSpot, relie } from './ball'

/**
 * Ground height at a spot, from the cache, looked up when missing. A spot
 * has to stay put for `waitMs` first, so a moving GPS dot doesn't fire a
 * lookup with every step.
 */
export function useElevation(p: LngLat | undefined, decimals: 4 | 5, waitMs = 0): number | undefined {
  const key = p ? elevationKey(p, decimals) : undefined
  const ft = useSyncExternalStore(
    elevations.subscribe,
    () => (key ? elevations.peek(key) : undefined),
  )
  useEffect(() => {
    if (!p || ft !== undefined) return
    const timer = setTimeout(() => void elevations.get(p, decimals), waitMs)
    return () => clearTimeout(timer)
    // The key captures the spot; p itself is a new array on every GPS fix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ft, decimals, waitMs])
  return ft
}

/** A height from up to this far away still stands in while the new spot loads. */
const KEEP_HEIGHT_YARDS = 35

/** The caddy's advice for the hole on screen, with live wind, height and temperature. */
export function useCaddy(view: ReturnType<typeof holeView>) {
  const { data: saved, update } = useStore()
  // Tournament Mode: slope, wind and temperature aren't looked up or counted.
  const rules = tournamentOn(saved)
  const data = useMemo(() => (rules ? { ...saved, settings: { ...saved.settings, useWind: false, useElevation: false, useTemperature: false } } : saved), [saved, rules])
  const { loc, target, weather, pick, setPick, ball: ballPick, setBall } = useLive()
  const player = loc.fix?.position
  const aim = target ?? greenMiddle(view.hole.green)
  const s = data.settings
  const tee = view.hole.tee
  const byTee = atTee(view.hole, player)
  const round = data.rounds.find((r) => r.id === data.activeRoundId)
  const ball = ballSpot(data, round, view.idx, player, ballPick, byTee)
  const onTee = byTee
  const trusted = s.useElevation && loc.quality === 'good' ? player : undefined
  // On the tee, the tee's own saved height is better than a lookup.
  const teeFt = useElevation(s.useElevation && onTee ? tee : undefined, 5)
  const hereFt = useElevation(onTee ? undefined : trusted, 4, 1200)
  const toFt = useElevation(s.useElevation ? aim : undefined, 5)

  // Walking onto a new 10 m patch: keep the last height until the new one
  // arrives, so the slope line and the club don't flicker.
  const last = useRef<{ at: LngLat; ft: number }>(undefined)
  const found = onTee ? teeFt : hereFt
  const foundAt = onTee ? tee : trusted
  useEffect(() => {
    if (found !== undefined && foundAt) last.current = { at: foundAt, ft: found }
  }, [found, foundAt])
  let fromFt = found
  // eslint-disable-next-line react-hooks/refs
  const prev = last.current
  if (fromFt === undefined && prev && trusted && yardsBetween(prev.at, trusted) <= KEEP_HEIGHT_YARDS) fromFt = prev.ft

  // What your own shots and rounds say: computed only when they change.
  const learned = useMemo(() => {
    const stats = clubStats(data.shots, data.bag)
    const greens = greensPlayed(data)
    const teeMiss = missSide(fairwayCounts(data.rounds.map((r) => r.scores), countedHistory(data)))
    return { stats, greens, teeMiss, shortOfGreens: missDepth(greens) === 'short' }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.shots, data.bag, data.history, data.rounds, data.courses])

  // Trouble on this hole, measured from where you stand toward the green.
  const middle = greenMiddle(view.hole.green)
  const here = loc.quality === 'good' && player && middle ? { player, middle } : undefined
  const reads = here ? hazardsInPlay(view.hole.hazards, here.player, here.middle) : []
  // Water or OB just long: your habit of coming up short shouldn't club you into it.
  const troubleLongAhead = here ? Boolean(troubleLong(reads, yardsBetween(here.player, here.middle))) : false

  const lieCost = useMemo(() => lieFactor(data.shots, learned.stats, ball.lie), [data.shots, learned, ball.lie])

  const conditions = {
    weather,
    fromFt,
    toFt,
    preferLonger: learned.shortOfGreens && !troubleLongAhead,
    uphill: ball.stance === 'up' && !troubleLongAhead,
    lie: ball.lie,
    lieFactor: lieCost?.factor,
    steadier: (club: Club, choices: Club[]) => steadierClub(club, choices, data.shots, learned.stats),
  }
  // In Tournament Mode this has no pick, and with no pick there is no plan, option, aim or landing area either.
  const first = caddyAdvice(data, view, player, loc.quality, target, conditions)
  /** The same spot and weather from another lie, for "what if I'm in the rough?" */
  const ifLie = (lie: BallLie): { advice?: typeof first.advice; cost?: string } => {
    if (rules) return {}
    const cost = lieFactor(data.shots, learned.stats, lie)
    const { advice } = caddyAdvice(data, view, player, loc.quality, target, { ...conditions, uphill: false, lie, lieFactor: cost?.factor })
    return { advice, cost: cost && cost.factor < 1 ? lieFactorWords(lie, cost) : undefined }
  }

  /** The height here is still being looked up, and it will count once it's in. */
  const heightComing = Boolean(trusted && !onTee && fromFt === undefined && first.advice && first.inReach && first.yards !== undefined && first.yards >= PLAYS_LIKE_MIN_YARDS)

  // Trouble ahead, with what it takes to reach and clear it today.
  const ready = here && !first.farAway ? here : undefined
  const use = { wind: s.useWind, temperature: s.useTemperature, elevation: false }
  const hazards: HazardRead[] = ready
    ? reads.map((r) => {
        if (!weather || (!s.useWind && !s.useTemperature)) return r
        const shotBearingDeg = bearingBetween(ready.player, ready.middle)
        const plays = (yards: number) => playsLike({ yards, shotBearingDeg, weather, use }).playsLike
        const reachPlays = plays(r.reach)
        const clearPlays = plays(r.clear)
        return Math.abs(clearPlays - r.clear) >= 3 ? { ...r, reachPlays, clearPlays } : r
      })
    : []

  const factor = lieCost?.factor ?? 1
  const favorite = useMemo(() => favoriteDistance(data.bag, learned.stats, s.approachYards), [data.bag, learned, s.approachYards])
  const fmt = (y: number) => (s.units === 'yards' ? `${Math.round(y)} yd` : `${Math.round(y * 0.9144)} m`)
  // Worked out once for the bag, not on every GPS fix.
  const odds = useMemo(() => new Map(data.bag.map((c) => [c.id, realWorld(data.shots, c, statsForClub(learned.stats, c))])), [data.shots, data.bag, learned])

  /** What today does to a full swing with this club at that spot: yards added or lost, and yards to aim off for the wind. */
  const today = (club: Club, at: LngLat, slope: boolean) => {
    const rise = slope ? (first.playsLike?.elevation ?? 0) : 0
    if (!ready || !weather || (!s.useWind && !s.useTemperature)) return { help: -rise, windAim: 0 }
    const pw = playsLike({ yards: club.carry, shotBearingDeg: bearingBetween(ready.player, at), weather, use })
    const side = aimSide(pw)
    return { help: club.carry - pw.playsLike - rise, windAim: side && pw.driftYards ? (side === 'right' ? pw.driftYards : -pw.driftYards) : 0 }
  }

  // Your fairway target, while you're still short of it.
  const fw = view.hole.fairway
  const fairway =
    ready && fw && alongAcross(ready.player, ready.middle, fw).along > 40
      ? { at: fw, hazards: hazardsInPlay(view.hole.hazards, ready.player, fw, yardsBetween(ready.player, fw) + 60) }
      : undefined

  const kind = first.advice?.kind
  // No plan once you've tapped your own target, for a putt, a pitch, or a
  // punch out, which goes wherever the gap is.
  const plannable = Boolean(ready && !target && kind && kind !== 'putt' && kind !== 'pitch' && first.lie !== 'recovery')
  const greenInReach = kind !== 'driver' && kind !== 'layup'

  const suited = clubsHere(data.bag, first.lie, first.onTee)

  /** Where to aim with this club, why, and where it will probably finish. */
  const look = (club: Club, approach: boolean): Look | undefined => {
    if (!ready || !plannable) return undefined
    const mine = odds.get(club.id)
    const doubt = lieDoubt(first.lie) ?? (mine && isRisky(mine) ? riskWords(mine, club.name) : undefined)
    const stats = statsForClub(learned.stats, club)
    const common = { from: ready.player, green: ready.middle, club, bag: suited, prefer: favorite.yards, fmt }
    if (approach) {
      const now = today(club, ready.middle, true)
      const pl = first.playsLike
      const side = pl ? aimSide(pl) : undefined
      const plan = planShot({
        ...common,
        approach,
        hazards,
        clubMiss: realLateral(stats),
        windAim: side && pl?.driftYards ? (side === 'right' ? pl.driftYards : -pl.driftYards) : 0,
        lieFactor: lieCost?.factor,
        doubt,
      })
      return { club, approach, plan, reads, odds: mine, carries: club.carry * factor + now.help, area: landingArea({ club, stats, help: now.help, drift: -now.windAim, lieFactor: factor }) }
    }
    // A tee shot or lay-up: down the fairway target when you're still short of it.
    // What this club really carries today, and how far the crosswind moves it.
    const now = today(club, fairway?.at ?? ready.middle, false)
    const carries = (club.carry + now.help) * factor
    const plan = planShot({
      ...common,
      carries,
      approach,
      hazards: reads,
      fairway,
      maybeDogleg: first.onTee && view.hole.par >= 4 && !fairway,
      teeMiss: first.onTee ? learned.teeMiss : undefined,
      windAim: now.windAim,
      // Off the tee the steadier club is already the pick.
      doubt: first.onTee ? undefined : doubt,
    })
    return { club, approach, plan, reads: fairway?.hazards ?? reads, odds: mine, carries, area: landingArea({ club, stats, help: now.help, drift: -now.windAim, lieFactor: factor }) }
  }

  // Up to three ways to play it. The recommended one is the caddy's call.
  const options: ShotOption[] =
    ready && plannable && first.advice?.club
      ? shotOptions({
          pick: first.advice.club,
          approach: greenInReach,
          toGreen: yardsBetween(ready.player, ready.middle),
          bag: suited,
          look,
          par3Tee: first.onTee && view.hole.par === 3,
          onTee: first.onTee,
          prefer: favorite.yards,
          preferSet: favorite.from === 'you',
          doubt: lieDoubt(first.lie),
          steadierWhy: first.steadier?.why,
          fmt,
        })
      : []
  const call = options.find((o) => o.kind === 'recommended')
  // The trouble, or the distance it leaves, changed the caddy's mind.
  const switched = call && first.advice?.club && call.club.id !== first.advice.club.id ? { from: first.advice.club, why: call.why } : undefined
  const result = switched
    ? {
        ...first,
        steadier: undefined,
        advice: { label: call!.approach || first.onTee ? call!.club.name : `Lay up: ${call!.club.name}`, club: call!.club, kind: call!.approach ? ('full' as const) : first.onTee ? ('driver' as const) : ('layup' as const) },
        ...(call!.approach ? {} : { playsLike: undefined, clubUp: false, clubUpReason: undefined }),
      }
    : first

  // Three clubs to choose from: the caddy's pick, one shorter and one longer.
  // The one you choose is shared with the Hole tab's aim ring.
  const pickKey = `${data.activeRoundId ?? ''}:${view.idx}:${result.advice?.club?.id ?? ''}`
  const clubs = data.bag.filter((c) => c.enabled && c.carry > 0 && !isPutter(c)).sort((a, b) => a.carry - b.carry)
  const pickIdx = result.advice?.club ? clubs.findIndex((c) => c.id === result.advice!.club!.id) : -1
  // Plus any club from the ways to play it, and one you asked for by name.
  const near = pickIdx >= 0 ? clubs.slice(Math.max(0, pickIdx - 1), pickIdx + 2) : []
  // By the green: a chip or the putter, whichever you like the look of.
  const putt = kind === 'putt' || (kind === 'pitch' && Boolean(player && canPutt(view.hole.green, player, first.lie)))
  const chip = kind === 'putt' ? chipClub(data.bag) : undefined
  const swings = clubs.filter((c) => near.includes(c) || c === chip || options.some((o) => o.club.id === c.id) || (pick?.key === pickKey && pick.clubId === c.id))
  const choices: Club[] = putt ? withPutter(swings, data.bag) : swings
  const mine = pick?.key === pickKey ? choices.find((c) => c.id === pick.clubId) : undefined
  const chosen = mine ?? result.advice?.club
  const chosenOption = options.find((o) => o.club.id === chosen?.id)
  // Going for the green only makes sense with a club that about gets there.
  const gets = (club: Club) => Boolean(ready && club.carry * factor + today(club, ready.middle, true).help >= yardsBetween(ready.player, ready.middle) - 30)
  /** One club you asked about, judged the way the caddy's own options are. None in Tournament Mode, since there's no plan then. */
  const judge = (club: Club, approach: boolean) => {
    const l = rules ? undefined : look(club, approach)
    if (!l || !ready) return undefined
    const toGreen = yardsBetween(ready.player, ready.middle)
    return { ...l, toGreen, risk: shotRisk(l, toGreen, fmt, lieDoubt(first.lie)), leaves: approach || !l.plan.exact ? undefined : l.plan.leaves, unsuited: !suited.some((c) => c.id === club.id) }
  }
  const tryClub = (club: Club) => judge(club, gets(club))
  /** Laying up: the caddy's own lay-up when it has one, or the club that leaves what you asked for. */
  const tryLayup = (leave?: number) => {
    if (!ready) return undefined
    const toGreen = yardsBetween(ready.player, ready.middle)
    const own = leave === undefined ? options.find((o) => !o.approach && o.kind !== 'attack' && !(first.onTee && o.club.id === first.advice?.club?.id)) : undefined
    const club = own?.club ?? layupClub(suited, leave === undefined && first.advice?.club ? first.advice.club : { id: '', name: '', carry: Infinity, enabled: true }, toGreen - (leave !== undefined ? leave - 10 : HALF_WEDGE_YARDS), toGreen, leave ?? favorite.yards)
    return club && judge(club, false)
  }
  const shown: Look | undefined = chosenOption ?? (chosen ? look(chosen, greenInReach && gets(chosen)) : undefined)

  // Where the club in hand will probably finish, for the map: at the plan's
  // aim spot, or straight at a target you tapped.
  const aimAt = target ?? (shown?.plan.exact ? shown.plan.at : undefined)
  const swing = chosen && kind && kind !== 'putt' && kind !== 'pitch' && first.lie !== 'recovery' && loc.quality === 'good' && player && !first.farAway
  let landing: { ring: LngLat[]; area: Look['area'] } | undefined
  if (swing && aimAt) {
    let area = shown?.area
    if (target) {
      const now = today(chosen, target, false)
      area = landingArea({ club: chosen, stats: statsForClub(learned.stats, chosen), help: now.help - (first.inReach ? (first.playsLike?.elevation ?? 0) : 0), drift: -now.windAim, lieFactor: factor })
    }
    // Too close for a full swing with this club: a part swing's finish isn't known, so none is drawn.
    if (area && chosen.carry <= yardsBetween(player, aimAt) * 1.25) landing = { area, ring: landingRing(area, player, aimAt) }
  }
  const choose = (id: string) => setPick(id === result.advice?.club?.id ? undefined : { clubId: id, key: pickKey })

  /** Says where the ball is: on the shot already logged here, or for the one you're about to hit. */
  const setLie = (lie: BallLie | undefined, stance: Stance | undefined) => {
    if (!round) return
    if (ball.shot) return update((d) => relie(d, ball.shot!, lie, stance))
    setBall(lie || stance ? { lie, stance, key: ballKey(round, view.idx), setAt: Date.now(), at: player } : undefined)
  }

  return { ...result, rules, heightComing, ball, setLie, lieCost, learned, hazards, options, option: chosenOption, shown, switched, favorite, landing, choices, chosen, picked: Boolean(mine), choose, plan: shown?.plan, ifLie, tryClub, tryLayup, suited: rules ? [] : suited.filter((c) => c.enabled && c.carry > 0).map((c) => ({ name: c.name, carry: c.carry * factor })) }
}

/** Looks up every tee and green on the round's holes, a few at a time, so they're ready offline. Returns how many heights are known. */
export async function prefetchHoleHeights(holes: Hole[], signal: AbortSignal, onProgress?: (done: number, total: number) => void): Promise<{ known: number; total: number }> {
  const spots = holes.flatMap((h) => [h.tee, h.green.front, greenMiddle(h.green), h.green.back]).filter((p): p is LngLat => Boolean(p))
  let next = 0
  let done = 0
  let known = 0
  const worker = async () => {
    while (next < spots.length && !signal.aborted) {
      const v = await elevations.get(spots[next++], 5)
      if (v !== undefined) known++
      onProgress?.(++done, spots.length)
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return { known, total: spots.length }
}
