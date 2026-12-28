import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

const BARS = 5
/** The middle bars move most, like a voice does. */
const SHAPE = [0.55, 0.85, 1, 0.8, 0.5]

/**
 * How loud the microphone hears you right now. Fed only by real sound: when
 * nothing comes in, it lies flat.
 */
export function VoiceMeter({ feed, size = 'small' }: { feed: RefObject<((level: number) => void) | null>; size?: 'small' | 'large' }) {
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const past: number[] = Array(BARS).fill(0) as number[]
    // Straight to the page, not through React: it changes about 20 times a second.
    feed.current = (level) => {
      past.unshift(level)
      past.length = BARS
      const bars = box.current?.children
      if (!bars) return
      for (let i = 0; i < BARS; i++) {
        const from = past[Math.abs(i - 2)]
        ;(bars[i] as HTMLElement).style.transform = `scaleY(${Math.max(0.12, Math.min(1, from * SHAPE[i] * 1.15)).toFixed(2)})`
      }
    }
    return () => {
      feed.current = null
    }
  }, [feed])
  return <span ref={box} className={`voice-meter ${size}`} aria-hidden="true">{SHAPE.map((_, i) => <i key={i} />)}</span>
}
