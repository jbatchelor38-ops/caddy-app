import { useEffect, useRef, useState } from 'react'
import { primeSpeech, readVoicePrefs, speakThen, warmSpeech } from '../platform/speech'

/** The ground height is usually here before you tap. This is as long as the caddy waits for it. */
const SETTLE_MS = 2500

/**
 * Says the shot out loud as you tap At My Ball. The words are read when it
 * starts talking, not when you tapped, so they match what's on the screen.
 */
export function useBallCall({ words, settling, canTap, place }: {
  words: () => string
  /** The caddy's numbers are about to change: the slope from here is still being looked up. */
  settling: boolean
  /** The button can be tapped, so the voice gets ready. */
  canTap: boolean
  /** Which hole it's about. Leaving it ends the talking. */
  place: string
}) {
  const [on] = useState(() => !readVoicePrefs().quietAtBall)
  const [due, setDue] = useState<{ until: number; first?: () => void }>()
  const [talking, setTalking] = useState(false)
  const hush = useRef<(() => void) | undefined>(undefined)
  const latest = useRef({ words })
  useEffect(() => {
    latest.current = { words }
  })

  const stop = () => {
    setDue(undefined)
    hush.current?.()
    hush.current = undefined
    setTalking(false)
  }
  useEffect(() => () => {
    setDue(undefined)
    hush.current?.()
    hush.current = undefined
    setTalking(false)
  }, [place])

  useEffect(() => {
    if (!due) return
    const go = () => {
      setDue(undefined)
      due.first?.()
      const text = latest.current.words()
      hush.current?.()
      hush.current = undefined
      setTalking(Boolean(text))
      if (!text) return
      hush.current = speakThen(text, () => {
        hush.current = undefined
        setTalking(false)
      })
    }
    if (!settling) return go()
    const t = setTimeout(go, Math.max(0, due.until - Date.now()))
    return () => clearTimeout(t)
  }, [due, settling])

  // The natural voice takes a few seconds to open, so that starts as you walk up, not as you tap.
  useEffect(() => {
    if (!on || !canTap) return
    const warm = () => {
      if (document.visibilityState !== 'hidden') warmSpeech()
    }
    warm()
    document.addEventListener('visibilitychange', warm)
    return () => document.removeEventListener('visibilitychange', warm)
  }, [on, canTap])

  /** Call it from the tap. `first` runs just before it talks, once the numbers are in. */
  const say = (first?: () => void) => {
    if (!on) return
    primeSpeech()
    setDue({ until: Date.now() + SETTLE_MS, first })
  }
  return { on, talking: talking || Boolean(due), say, stop }
}
