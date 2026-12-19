import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { Club, Hole, LngLat } from '../domain/types'
import { bearingBetween, greenMiddle, yardsBetween } from '../geo/geo'
import { elevationKey, elevations } from '../platform/elevation'
import { useLive } from './live'
import { clubStats, fairwayCounts, greenCounts, missDepth, missSide, realLateral, statsForClub } from '../domain/learning'
import { aimSide, playsLike } from '../domain/playsLike'
import { hazardsInPlay, planShot } from '../domain/strategy'
import type { HazardRead, ShotPlan } from '../domain/strategy'
import { caddyAdvice, holeView } from './round'
import { useStore } from './store'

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
  const { data } = useStore()
  const { loc, target, weather } = useLive()
  const player = loc.fix?.position
  const aim = target ?? greenMiddle(view.hole.green)
  const s = data.settings
  const tee = view.hole.tee
  const onTee = Boolean(player && tee && yardsBetween(player, tee) < 30)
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
    const teeMiss = missSide(fairwayCounts(data.rounds.map((r) => r.scores), data.history))
    return { stats, greens, teeMiss, shortOfGreens: missDepth(greens) === 'short' }
  }, [data.shots, data.bag, data.history, data.rounds])

  const result = caddyAdvice(data, view, player, loc.quality, target, { weather, fromFt, toFt, preferLonger: learned.shortOfGreens })

  // Trouble ahead, with what it takes to reach and clear it today.
  const middle = greenMiddle(view.hole.green)
  const ready = loc.quality === 'good' && !result.farAway && player && middle ? { player, middle } : undefined
  const hazards: HazardRead[] = ready
    ? hazardsInPlay(view.hole.hazards, ready.player, ready.middle).map((r) => {
        if (!weather || (!s.useWind && !s.useTemperature)) return r
        const shotBearingDeg = bearingBetween(ready.player, ready.middle)
        const use = { wind: s.useWind, temperature: s.useTemperature, elevation: false }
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
    const approach = kind !== 'driver' && kind !== 'layup'
    const pl = result.playsLike
    const side = pl ? aimSide(pl) : undefined
    const windAim = side && pl?.driftYards ? (side === 'right' ? pl.driftYards : -pl.driftYards) : 0
    return planShot({
      from: ready.player,
      green: ready.middle,
      club,
      carries: result.clubInWind?.club.id === club.id ? result.clubInWind.carries : undefined,
      approach,
      hazards,
      bag: data.bag,
      clubMiss: approach ? realLateral(statsForClub(learned.stats, club)) : undefined,
      teeMiss: !approach && result.onTee ? learned.teeMiss : undefined,
      windAim,
      fmt: (y) => (s.units === 'yards' ? `${Math.round(y)} yd` : `${Math.round(y * 0.9144)} m`),
    })
  }

  return { ...result, learned, hazards, planFor, plan: planFor(result.advice?.club) }
}

/** Looks up every tee and green on the round's holes, one at a time, so they're ready offline. */
export async function prefetchHoleHeights(holes: Hole[], signal: AbortSignal): Promise<void> {
  const spots = holes.flatMap((h) => [h.tee, h.green.front, greenMiddle(h.green), h.green.back]).filter((p): p is LngLat => Boolean(p))
  for (const p of spots) {
    if (signal.aborted) return
    await elevations.get(p, 5)
  }
}
