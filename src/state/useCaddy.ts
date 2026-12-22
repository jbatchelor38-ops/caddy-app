import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { BallLie, Club, Hole, LngLat, Stance } from '../domain/types'
import { bearingBetween, greenMiddle, yardsBetween } from '../geo/geo'
import { elevationKey, elevations } from '../platform/elevation'
import { useLive } from './live'
import { clubStats, fairwayCounts, greenCounts, missDepth, missSide, realLateral, statsForClub } from '../domain/learning'
import { aimSide, playsLike } from '../domain/playsLike'
import { alongAcross, hazardsInPlay, planShot, troubleLong } from '../domain/strategy'
import type { HazardRead, ShotPlan } from '../domain/strategy'
import { countedHistory } from './imported'
import { caddyAdvice, holeView } from './round'
import { useStore } from './store'
import { lieDoubt } from '../domain/lie'
import { isRisky, lieFactor, realWorld, riskWords, steadierClub } from '../domain/profile'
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
  const { data, update } = useStore()
  const { loc, target, weather, pick, setPick, ball: ballPick, setBall } = useLive()
  const player = loc.fix?.position
  const aim = target ?? greenMiddle(view.hole.green)
  const s = data.settings
  const tee = view.hole.tee
  const byTee = Boolean(player && tee && yardsBetween(player, tee) < 30)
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
    const greens = greenCounts(data.history)
    const teeMiss = missSide(fairwayCounts(data.rounds.map((r) => r.scores), countedHistory(data)))
    return { stats, greens, teeMiss, shortOfGreens: missDepth(greens) === 'short' }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.shots, data.bag, data.history, data.rounds])

  // Trouble on this hole, measured from where you stand toward the green.
  const middle = greenMiddle(view.hole.green)
  const here = loc.quality === 'good' && player && middle ? { player, middle } : undefined
  const reads = here ? hazardsInPlay(view.hole.hazards, here.player, here.middle) : []
  // Water or OB just long: your habit of coming up short shouldn't club you into it.
  const troubleLongAhead = here ? Boolean(troubleLong(reads, yardsBetween(here.player, here.middle))) : false

  const lieCost = useMemo(() => lieFactor(data.shots, learned.stats, ball.lie), [data.shots, learned, ball.lie])

  const result = caddyAdvice(data, view, player, loc.quality, target, {
    weather,
    fromFt,
    toFt,
    preferLonger: learned.shortOfGreens && !troubleLongAhead,
    uphill: ball.stance === 'up' && !troubleLongAhead,
    lie: ball.lie,
    lieFactor: lieCost?.factor,
    steadier: (club, choices) => steadierClub(club, choices, data.shots, learned.stats),
  })

  // Trouble ahead, with what it takes to reach and clear it today.
  const ready = here && !result.farAway ? here : undefined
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

  /** Where to aim with this club, and why. None once you've tapped your own target, or near the green. */
  const planFor = (club: Club | undefined): ShotPlan | undefined => {
    const kind = result.advice?.kind
    if (!ready || !club || target || kind === 'putt' || kind === 'pitch' || !kind) return undefined
    // A punch out goes wherever the gap is: there's no line to plan.
    if (result.lie === 'recovery') return undefined
    const approach = kind !== 'driver' && kind !== 'layup'
    const odds = realWorld(data.shots, club, statsForClub(learned.stats, club))
    const doubt = lieDoubt(result.lie) ?? (odds && isRisky(odds) ? riskWords(odds, club.name) : undefined)
    const fmt = (y: number) => (s.units === 'yards' ? `${Math.round(y)} yd` : `${Math.round(y * 0.9144)} m`)
    if (approach) {
      const pl = result.playsLike
      const side = pl ? aimSide(pl) : undefined
      return planShot({
        from: ready.player,
        green: ready.middle,
        club,
        approach,
        hazards,
        bag: data.bag,
        clubMiss: realLateral(statsForClub(learned.stats, club)),
        windAim: side && pl?.driftYards ? (side === 'right' ? pl.driftYards : -pl.driftYards) : 0,
        lieFactor: lieCost?.factor,
        doubt,
        fmt,
      })
    }
    // A tee shot or lay-up: down the fairway target when you're still short of it.
    const fw = view.hole.fairway
    const fairway =
      fw && alongAcross(ready.player, ready.middle, fw).along > 40
        ? { at: fw, hazards: hazardsInPlay(view.hole.hazards, ready.player, fw, yardsBetween(ready.player, fw) + 60) }
        : undefined
    // What this club really carries today, and how far the crosswind moves it.
    let carries = club.carry
    let windAim = 0
    if (weather && (s.useWind || s.useTemperature)) {
      const shotBearingDeg = bearingBetween(ready.player, fairway?.at ?? ready.middle)
      const pw = playsLike({ yards: club.carry, shotBearingDeg, weather, use })
      carries = club.carry - (pw.playsLike - club.carry)
      const side = aimSide(pw)
      if (side && pw.driftYards) windAim = side === 'right' ? pw.driftYards : -pw.driftYards
    }
    return planShot({
      from: ready.player,
      green: ready.middle,
      club,
      carries: carries * (lieCost?.factor ?? 1),
      approach,
      hazards: reads,
      fairway,
      maybeDogleg: result.onTee && view.hole.par >= 4 && !fairway,
      bag: data.bag,
      teeMiss: result.onTee ? learned.teeMiss : undefined,
      windAim,
      // Off the tee the steadier club is already the pick.
      doubt: result.onTee ? undefined : doubt,
      fmt,
    })
  }

  // Three clubs to choose from: the caddy's pick, one shorter and one longer.
  // The one you choose is shared with the Hole tab's aim ring.
  const pickKey = `${data.activeRoundId ?? ''}:${view.idx}:${result.advice?.club?.id ?? ''}`
  const clubs = data.bag.filter((c) => c.enabled && c.carry > 0).sort((a, b) => a.carry - b.carry)
  const pickIdx = result.advice?.club ? clubs.findIndex((c) => c.id === result.advice!.club!.id) : -1
  const choices: Club[] = pickIdx >= 0 ? clubs.slice(Math.max(0, pickIdx - 1), pickIdx + 2) : []
  const mine = pick?.key === pickKey ? choices.find((c) => c.id === pick.clubId) : undefined
  const chosen = mine ?? result.advice?.club
  const choose = (id: string) => setPick(id === result.advice?.club?.id ? undefined : { clubId: id, key: pickKey })

  /** Says where the ball is: on the shot already logged here, or for the one you're about to hit. */
  const setLie = (lie: BallLie | undefined, stance: Stance | undefined) => {
    if (!round) return
    if (ball.shot) return update((d) => relie(d, ball.shot!, lie, stance))
    setBall(lie || stance ? { lie, stance, key: ballKey(round, view.idx), setAt: Date.now(), at: player } : undefined)
  }

  return { ...result, ball, setLie, lieCost, learned, hazards, planFor, choices, chosen, picked: Boolean(mine), choose, plan: planFor(chosen) }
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
