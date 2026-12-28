import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { holesMeant, readTold, wantsUndo, yesNo } from '../domain/spoken'
import type { Told } from '../domain/spoken'
import type { Course, HoleScore, Round } from '../domain/types'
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
import { sameScore, ToldCard, toldWords } from './ToldCard'
import type { Done, ToldActions } from './ToldCard'
import { UndoCard } from './UndoCard'

interface Card { n: number; told: Told; hole: number; text: string; base?: HoleScore; or?: number }
// A score you haven't saved or turned down yet, kept while the app is open.
// Closing the sheet isn't a no, and a correction needs the rest of the score.
let waiting: { at: string; card: Card; draft: HoleScore; was: HoleScore } | undefined

/**
 * Ask or tell the caddy during a round, over whichever tab you're on.
 * Questions get answers; scores, clubs, lies and notes get a card to check
 * first. Nothing is saved until you say so.
 */
export function AskSheet({ round, course, view, caddy, listenNow, onClose }: {
  round: Round
  course: Course
  view: ReturnType<typeof holeView>
  caddy: ReturnType<typeof useCaddy>
  /** Start listening as it opens. */
  listenNow?: boolean
  onClose: () => void
}) {
  const { data } = useStore()
  const { loc, target } = useLive()
  const ctx = useMemo(() => caddyContext(data), [data])
  const call = shotCall({ data, view, course, round, caddy, target, hasFix: Boolean(loc.fix), quality: loc.quality })
  const live = liveHole({ data, round, course, view, caddy, call, player: loc.fix?.position, target })
  // The hole a score or note is about is the one you were on when you said it.
  const at = `${round.id}:${view.idx}`
  // Only on the same hole, and only if its score hasn't been changed another way since.
  const [resumed] = useState(() => (waiting?.at === at && sameScore(round.scores[waiting.card.hole - 1], waiting.was) ? waiting : undefined))
  const [told, setToldState] = useState<Card | undefined>(resumed?.card)
  const setTold = (card: Card | undefined) => {
    waiting = undefined
    setToldState(card)
  }
  const [saved, setSaved] = useState<Done>()
  const actions = useRef<ToldActions | null>(null)
  const talk = useRef<(() => void) | null>(null)
  const count = useRef(resumed?.card.n ?? 0)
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

  /** Reads what was said. `last` settles which hole "my last hole" is, once you've picked. */
  const read = (text: string, meant: { that: number; last: number }) =>
    readTold(text, { bag: data.bag, par: (h) => (course.parsUnchecked ? undefined : view.holes[h ? h - 1 : view.idx]?.par), ...meant })

  const tell = (text: string): string | undefined => {
    if (wantsUndo(text)) {
      if (told) setTold(undefined)
      else if (saved?.undo) takeBack(saved.undo)
      else return 'There\u2019s nothing to take back here.'
      return told ? 'Okay, not saved.' : 'Taken back.'
    }
    const yes = told && yesNo(text)
    if (told && yes !== undefined) {
      if (yes && actions.current) return actions.current.save()
      setTold(undefined)
      return 'Okay, not saved.'
    }
    // A score card still waiting for your yes is the one you're adding to.
    const open = told?.told.kind === 'score' ? told : undefined
    const meant = holesMeant(round.scores, view.idx + 1, open?.hole ?? saved?.hole)
    const t = read(text, meant)
    if (!t) return undefined
    // Lies and clubs only matter to the advice, which is off.
    if (caddy.rules && (t.kind === 'club' || t.kind === 'lie')) return undefined
    const more = open && t.kind === 'score' && !t.hole && t.score.strokes === undefined
    const hole = t.kind === 'score' && t.hole && view.holes[t.hole - 1] ? t.hole : more ? open.hole : view.idx + 1
    if (t.kind === 'score' && t.hole && t.hole !== hole) t.check.push(`This round has no hole ${t.hole}, so this is for the hole you\u2019re on.`)
    setSaved(undefined)
    setTold({
      n: ++count.current,
      told: t,
      hole,
      text,
      ...(open?.hole === hole && t.kind === 'score' && actions.current?.draft ? { base: actions.current.draft } : {}),
      ...(t.kind === 'score' && t.fixes === 'last' && meant.or ? { or: meant.or } : {}),
    })
    return toldWords(t, hole)
  }
  /** The other hole you may have meant: read again, since "a par" depends on it. */
  const otherHole = (hole: number) => {
    const t = told && read(told.text, { that: hole, last: hole })
    if (t) setTold({ n: ++count.current, told: t, hole, text: told.text, or: told.hole })
  }
  const takeBack = (undo: () => void) => {
    undo()
    setSaved({ text: 'Taken back.' })
  }

  return createPortal(
    <div className="log-backdrop" onClick={onClose}>
      <div ref={sheet} className="log-sheet ask-sheet" role="dialog" aria-modal="true" aria-label="Ask or tell your caddy" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="grabber" aria-hidden="true" />
        <div className="log-head">
          <button className="icon-btn close-btn" onClick={onClose} aria-label="Close"><CloseIcon size={16} /></button>
          <div className="stack">
            <h2 className="card-title">Your Caddy</h2>
            <span className="secondary small">Hole {view.idx + 1} · {live.name}</span>
          </div>
        </div>
        <AskPanel id={`${round.id}:${view.idx}`} ctx={ctx} live={live} onTell={tell} talker={talk} listenNow={listenNow && !resumed}>
          {told && (
            <ToldCard
              key={told.n}
              told={told.told}
              hole={told.hole}
              base={told.base}
              resume={told.n === resumed?.card.n ? resumed.draft : undefined}
              onDraft={(draft) => {
                waiting = { at, card: told, draft, was: round.scores[told.hole - 1] ?? {} }
              }}
              or={told.or}
              onTalk={() => talk.current?.()}
              onHole={otherHole}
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
            ? <UndoCard text={saved.text} onUndo={() => takeBack(saved.undo!)} />
            : <p className="footnote" role="status">{saved.text}</p>)}
        </AskPanel>
        {caddy.rules ? (
          <p className="footnote">Tournament Mode: I can take a score or a note, and tell you a distance. No clubs, aim or plays-like until the round is finished.</p>
        ) : <LearnMore short="Ask about the shot, or tell me what happened.">
          Try &ldquo;I made a five with two putts and missed the fairway right&rdquo;, &ldquo;Make that a six
          instead&rdquo;, &ldquo;Change my last hole to a par&rdquo;, &ldquo;I chunked that 7 iron&rdquo;, &ldquo;Use my 7
          iron&rdquo; or &ldquo;Note: wind was swirling&rdquo;. You check it before anything is saved, and &ldquo;Undo that&rdquo; takes it back.
        </LearnMore>}
      </div>
    </div>,
    document.body,
  )
}
