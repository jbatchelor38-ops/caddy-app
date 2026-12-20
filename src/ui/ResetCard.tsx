import { useMemo, useState } from 'react'
import { resetTip } from '../domain/mental'
import type { Hole, Round } from '../domain/types'
import { caddyContext } from '../state/caddyContext'
import { useStore } from '../state/store'
import { Coach } from './Coach'
import { CloseIcon } from './icons'

// Tips put away while the app is open, by round and hole.
const dismissed = new Set<string>()

/**
 * After a bad hole, a short reset for the next one: until you score it or
 * put the tip away. "Breathe" opens the coach with the tip.
 */
export function ResetCard({ round, holes, idx, compact }: { round: Round; holes: Hole[]; idx: number; compact?: boolean }) {
  const { data } = useStore()
  const level = useMemo(() => caddyContext(data).index, [data])
  const [, setTick] = useState(0)
  const [coach, setCoach] = useState(false)
  const key = `${round.id}:${idx}`
  const tip = useMemo(() => {
    if (idx < 1 || round.scores[idx]?.strokes !== undefined) return undefined
    const prev = { score: round.scores[idx - 1], par: holes[idx - 1].par }
    const before = idx >= 2 ? { score: round.scores[idx - 2], par: holes[idx - 2].par } : undefined
    return resetTip(prev, before, level !== undefined ? Math.round(level) : undefined)
  }, [round.scores, holes, idx, level])
  if (!tip || (dismissed.has(key) && !coach)) return null
  const close = () => {
    dismissed.add(key)
    setTick((t) => t + 1)
  }
  return (
    <>
      <div className={compact ? 'reset-card compact' : 'reset-card card'} role="note" aria-label={tip.title}>
        <div className="reset-text">
          <b>{tip.title}.</b> {compact ? tip.goal : `${tip.text} ${tip.goal}`}
        </div>
        <div className="reset-actions">
          <button className="btn-small" onClick={() => setCoach(true)}>Breathe</button>
          <button className="reset-x" aria-label="Put the tip away" onClick={close}><CloseIcon size={14} /></button>
        </div>
      </div>
      {coach && <Coach mode="reset" tip={tip} onClose={() => { setCoach(false); close() }} />}
    </>
  )
}
