import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { readTold, yesNo } from '../domain/spoken'
import type { Told } from '../domain/spoken'
import type { Course, Round } from '../domain/types'
import { caddyContext } from '../state/caddyContext'
import { useLive } from '../state/live'
import type { holeView } from '../state/round'
import { useStore } from '../state/store'
import type { useCaddy } from '../state/useCaddy'
import { AskPanel } from './AskPanel'
import { CloseIcon } from './icons'
import { LearnMore } from './LearnMore'
import { liveHole } from './liveHole'
import { shotCall } from './shotCall'
import { ToldCard, toldWords } from './ToldCard'
import type { ToldActions } from './ToldCard'
import { UndoCard } from './UndoCard'

/**
 * Ask or tell the caddy during a round, over whichever tab you're on.
 * Questions get answers; scores, clubs, lies and notes get a card to check
 * first. Nothing is saved until you say so.
 */
export function AskSheet({ round, course, view, caddy, onClose }: {
  round: Round
  course: Course
  view: ReturnType<typeof holeView>
  caddy: ReturnType<typeof useCaddy>
  onClose: () => void
}) {
  const { data } = useStore()
  const { loc, target } = useLive()
  const ctx = useMemo(() => caddyContext(data), [data])
  const call = shotCall({ data, view, course, round, caddy, target, hasFix: Boolean(loc.fix), quality: loc.quality })
  const live = liveHole({ data, round, course, view, caddy, call, player: loc.fix?.position, target })
  // The hole a score or note is about is the one you were on when you said it.
  const [told, setTold] = useState<{ n: number; told: Told; hole: number }>()
  const [saved, setSaved] = useState<{ text: string; undo?: () => void }>()
  const actions = useRef<ToldActions | null>(null)
  const count = useRef(0)
  const sheet = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    sheet.current?.focus()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      prev?.focus?.()
    }
  }, [])

  const tell = (text: string): string | undefined => {
    const yes = told && yesNo(text)
    if (told && yes !== undefined) {
      if (yes && actions.current) return actions.current.save()
      setTold(undefined)
      return 'Okay, not saved.'
    }
    const t = readTold(text, { bag: data.bag, par: (h) => (course.parsUnchecked ? undefined : view.holes[h ? h - 1 : view.idx]?.par) })
    if (!t) return undefined
    // Lies and clubs only matter to the advice, which is off.
    if (caddy.rules && (t.kind === 'club' || t.kind === 'lie')) return undefined
    setSaved(undefined)
    const hole = t.kind === 'score' && t.hole && view.holes[t.hole - 1] ? t.hole : view.idx + 1
    if (t.kind === 'score' && t.hole && t.hole !== hole) t.check.push(`This round has no hole ${t.hole}, so this is for the hole you\u2019re on.`)
    setTold({ n: ++count.current, told: t, hole })
    return toldWords(t, hole)
  }

  return createPortal(
    <div className="log-backdrop" onClick={onClose}>
      <div ref={sheet} className="log-sheet ask-sheet" role="dialog" aria-modal="true" aria-label="Ask or tell your caddy" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="grabber" aria-hidden="true" />
        <div className="log-head">
          <div className="stack">
            <h2 className="card-title">Your Caddy</h2>
            <span className="secondary small">Hole {view.idx + 1} · {live.name}</span>
          </div>
          <button className="icon-btn close-btn" onClick={onClose} aria-label="Close"><CloseIcon size={16} /></button>
        </div>
        <AskPanel id={`${round.id}:${view.idx}`} ctx={ctx} live={live} onTell={tell}>
          {told && (
            <ToldCard
              key={told.n}
              told={told.told}
              hole={told.hole}
              round={round}
              course={course}
              view={view}
              caddy={caddy}
              actions={actions}
              onDone={(s) => {
                setTold(undefined)
                setSaved(s)
              }}
            />
          )}
          {saved && (saved.undo
            ? <UndoCard text={saved.text} onUndo={() => { saved.undo!(); setSaved({ text: 'Taken back.' }) }} />
            : <p className="footnote" role="status">{saved.text}</p>)}
        </AskPanel>
        {caddy.rules ? (
          <p className="footnote">Tournament Mode: I can take a score or a note, and tell you a distance. No clubs, aim or plays-like until the round is finished.</p>
        ) : <LearnMore short="Ask about the shot, or tell me what happened.">
          Try &ldquo;I made a five with two putts and missed the fairway right&rdquo;, &ldquo;Use my 7 iron&rdquo;,
          &ldquo;I&rsquo;m in the deep rough&rdquo; or &ldquo;Note: wind was swirling&rdquo;. You check it before anything is
          saved. Your iPhone turns speech into words, which may use Apple&rsquo;s servers. iPhones only let the microphone
          button listen about once every two minutes. In between, it opens your keyboard, and the microphone key there does the same job.
        </LearnMore>}
      </div>
    </div>,
    document.body,
  )
}
