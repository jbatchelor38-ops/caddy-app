import { useEffect, useState } from 'react'
import type { Hole, Round } from '../domain/types'
import { yardsBetween } from '../geo/geo'
import { targetIsOld } from './game'
import { useLive } from './live'
import { useStore } from './store'

/**
 * Runs what a tap at your ball does, for the shot you're about to hit. A
 * target left from the last shot is let go first, and the tap waits for the
 * caddy to pick again, so the old spot never sets this shot's club or aim.
 */
export function useNextShot<T>(round: Round | undefined, hole: number, view: Pick<Hole, 'tee' | 'green'>, go: (arg: T) => void): (arg: T) => void {
  const { data } = useStore()
  const { loc, target, targetSet, setTarget } = useLive()
  const [waiting, setWaiting] = useState<{ arg: T }>()
  useEffect(() => {
    if (!waiting) return
    setWaiting(undefined)
    go(waiting.arg)
    // Only when a tap is waiting: `go` is new on every render, and this one already sees the target gone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting])
  return (arg) => {
    if (!round || !target || !targetIsOld(data, round, hole, view, targetSet, loc.fix?.position, yardsBetween)) return go(arg)
    setTarget(undefined)
    setWaiting({ arg })
  }
}
