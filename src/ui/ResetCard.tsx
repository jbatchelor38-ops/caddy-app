import { useMemo, useState } from 'react'
import { isGoodNews, roundTip } from '../domain/mental'
import { manner } from '../domain/persona'
import { allowed, inTournament } from '../domain/tournament'
import type { Hole, Round } from '../domain/types'
import { caddyContext } from '../state/caddyContext'
import { useStore } from '../state/store'
import { Coach } from './Coach'
import { CloseIcon } from './icons'

// Tips put away while the app is open, by round and hole.
const dismissed = new Set<string>()

/**
 * A short word for the next hole, after a bad one, a pattern or a good run:
 * until you score it or put the tip away. How often is up to you, in Settings. "Breathe" opens the coach with the tip.
 */
export function ResetCard({ round, holes, idx, compact }: { round: Round; holes: Hole[]; idx: number; compact?: boolean }) {
  const { data } = useStore()
  const level = useMemo(() => caddyContext(data).index, [data])
  const [, setTick] = useState(0)
  const [coach, setCoach] = useState(false)
  const key = `${round.id}:${idx}`
  const today = allowed('today', inTournament(round))
  const tip = useMemo(() => {
    // A tip built from how today is going is the kind of help a competition doesn't allow.
    if (!today || idx < 1 || round.scores[idx]?.strokes !== undefined) return undefined
    return roundTip({
      holes,
      scores: round.scores,
      idx,
      level: level !== undefined ? Math.round(level) : undefined,
      goal: round.goal,
      quiet: round.quiet,
      tips: data.settings.coachTips ?? 'all',
    })
  }, [round.scores, today, round.goal, round.quiet, holes, idx, level, data.settings.coachTips])
  if (!tip || (dismissed.has(key) && !coach)) return null
  const say = manner(data.settings.persona, isGoodNews(tip) ? 'good' : 'trouble', `${key}:${tip.title}`)
  const close = () => {
    dismissed.add(key)
    setTick((t) => t + 1)
  }
  return (
    <>
      <div className={compact ? 'reset-card compact' : 'reset-card card'} role="note" aria-label={tip.title}>
        <div className="reset-text">
          <b>{tip.title}.</b> {compact ? tip.goal : [say.before, tip.text, tip.goal, say.after].filter(Boolean).join(' ')}
        </div>
        <div className="reset-actions">
          {!isGoodNews(tip) && <button className="btn-small" onClick={() => setCoach(true)}>Breathe</button>}
          <button className="reset-x" aria-label="Put the tip away" onClick={close}><CloseIcon size={14} /></button>
        </div>
      </div>
      {coach && <Coach mode="reset" tip={tip} onClose={() => { setCoach(false); close() }} />}
    </>
  )
}
