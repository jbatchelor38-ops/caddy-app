import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { holesMeant, readTold, wantsUndo, yesNo } from '../domain/spoken'
import { tellsShots } from '../domain/shotStory'
import type { Course, HoleScore, Round } from '../domain/types'
import { caddyContext } from '../state/caddyContext'
import { useLive } from '../state/live'
import type { holeView } from '../state/round'
import { newId } from '../state/helpers'
import { saveSpokenNote, undoSpokenNote } from '../state/spokenNote'
import type { SavedNote } from '../state/spokenNote'
import { useStore } from '../state/store'
import type { useCaddy } from '../state/useCaddy'
import { AskPanel } from './AskPanel'
import type { Reply } from './AskPanel'
import { tap } from '../platform/haptics'
import { CloseIcon } from './icons'
import { LearnMore } from './LearnMore'
import { liveHole } from './liveHole'
import { shotCall } from './shotCall'
import { sameScore, ToldCard, toldWords } from './ToldCard'
import type { Checked, Done, ToldActions } from './ToldCard'
import { SavedNoteCard } from './SavedNoteCard'
import { UndoCard } from './UndoCard'

interface Card { n: number; told: Checked; hole: number; text: string; base?: HoleScore; or?: number }
// A score you haven't saved or turned down yet, kept while the app is open.
// Closing the sheet isn't a no, and a correction needs the rest of the score.
let waiting: { at: string; card: Card; draft: HoleScore; was: HoleScore } | undefined

/**
 * Ask or tell the caddy during a round, over whichever tab you're on.
 * Questions get answers; scores, clubs and lies get a card to check first. A
 * note saves as you say it, with Undo and Edit, so you never say it twice.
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
  const { data, update } = useStore()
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
  const [saved, setSavedState] = useState<Done>()
  const [note, setNote] = useState<SavedNote>()
  /** Sounded like a note, on a turn nobody tapped for: kept only on your yes. */
  const [maybe, setMaybe] = useState<string>()
  // One thing to take back at a time: the last one.
  const setSaved = (s: Done | undefined) => {
    setNote(undefined)
    setSavedState(s)
  }
  const actions = useRef<ToldActions | null>(null)
  const talk = useRef<(() => void) | null>(null)
  const ask = useRef<((text: string) => void) | null>(null)
  const hush = useRef<(() => void) | null>(null)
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

  /** Saves it as said, in place of `old` when you're fixing one. A score card waiting for your yes stays put. */
  const keepNote = (text: string, old?: SavedNote, scored = false): string => {
    const id = newId('log')
    const now = old?.at ?? Date.now()
    const spot = { round, course, hole: old?.hole ?? view.idx + 1, par: view.holes[(old?.hole ?? view.idx + 1) - 1].par, onTee: caddy.onTee, club: caddy.chosen?.name, scored }
    const put = (d: typeof data) => saveSpokenNote(old ? undoSpokenNote(d, old) : d, text, spot, id, now)
    const next = put(data).saved
    update((d) => put(d).data)
    setSaved(undefined)
    setMaybe(undefined)
    setNote(next)
    tap()
    return 'Note saved.'
  }
  const dropNote = () => {
    if (!note) return
    update((d) => undoSpokenNote(d, note))
    setSaved({ text: 'Note taken back.' })
  }

  const tell = (text: string, auto: boolean): Reply | undefined => {
    if (maybe !== undefined && yesNo(text) !== undefined) {
      if (yesNo(text)) return { say: keepNote(maybe), heard: 'finished' }
      setMaybe(undefined)
      return { say: 'Okay, not saved.', heard: 'finished' }
    }
    if (maybe !== undefined) setMaybe(undefined)
    const kept = told?.told.kind
    const yes = told && yesNo(text)
    const say = tellCard(text, auto)
    if (say === undefined) return undefined
    if (/\?$|^Which one/.test(say)) return { say, heard: 'asked' }
    // With the club or the lie set, the next question is usually about the shot.
    return { say, heard: yes && kept !== 'score' ? 'answered' : 'finished' }
  }
  const tellCard = (text: string, auto: boolean): string | undefined => {
    if (wantsUndo(text)) {
      if (note) {
        dropNote()
        return 'Taken back.'
      }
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
    if (t.kind === 'note') {
      // Nobody tapped for this turn, so it may be someone else's story.
      if (!auto || /^(?:(?:make|add|take) an? )?(?:note|log)\b/i.test(text)) return keepNote(t.note)
      setMaybe(t.note)
      return 'Want me to keep that as a note?'
    }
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
    // "Chunked my second and made a six": the shots are kept, and the score waits for your yes.
    if (t.kind === 'score' && !t.fixes && hole === view.idx + 1 && tellsShots(text, data.bag)) return `${keepNote(text, undefined, true)} ${toldWords(t, hole)}`
    return toldWords(t, hole)
  }
  /** The other hole you may have meant: read again, since "a par" depends on it. */
  const otherHole = (hole: number) => {
    const t = told && read(told.text, { that: hole, last: hole })
    if (t && t.kind !== 'note') setTold({ n: ++count.current, told: t, hole, text: told.text, or: told.hole })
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
            <h2 className="card-title">{data.settings.caddyName ?? 'Your Caddy'}</h2>
            <span className="secondary small">Hole {view.idx + 1} · {live.name}</span>
          </div>
        </div>
        <AskPanel id={`${round.id}:${view.idx}`} ctx={ctx} live={live} onTell={tell} onNote={keepNote} talker={talk} asker={ask} ender={hush} listenNow={listenNow && !resumed}>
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
              onNote={note ? undefined : () => {
                setTold(undefined)
                keepNote(told.text)
              }}
              onDone={(s) => {
                hush.current?.()
                setTold(undefined)
                setSaved(s)
              }}
            />
          )}
          {maybe !== undefined && (
            <section className="card saved-note" aria-label="Keep this as a note?">
              <div className="stack">
                <h3 className="card-title">Keep This as a Note?</h3>
                <p className="body">&ldquo;{maybe}&rdquo;</p>
              </div>
              <div className="btn-row">
                <button className="btn-filled" onClick={() => { hush.current?.(); keepNote(maybe) }}>Keep Note</button>
                <button className="btn-tinted" onClick={() => { hush.current?.(); setMaybe(undefined) }}>Don&rsquo;t Keep</button>
              </div>
            </section>
          )}
          {note && (
            <SavedNoteCard
              key={note.id}
              note={note}
              stay={Boolean(told)}
              onEdit={(text) => keepNote(text, note)}
              onUndo={dropNote}
              onAsk={() => {
                update((d) => undoSpokenNote(d, note))
                setSaved(undefined)
                ask.current?.(note.words)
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
          Talk, and I&rsquo;ll listen for a follow-up after I answer, like &ldquo;What if I lay up?&rdquo;, &ldquo;What about my 6 iron?&rdquo; or &ldquo;Why?&rdquo;. Say &ldquo;That&rsquo;s all&rdquo; or just go quiet to finish. You can also tell me &ldquo;I made a five with two putts and missed the fairway right&rdquo;, &ldquo;Make that a six
          instead&rdquo;, &ldquo;Change my last hole to a par&rdquo;, &ldquo;I chunked that 7 iron&rdquo;, &ldquo;Sliced my drive and chunked my
          second shot&rdquo;, &ldquo;Use my 7
          iron&rdquo; or &ldquo;Note: wind was swirling&rdquo;. You check a score, club or lie before it&rsquo;s saved. A note saves as you say it, and &ldquo;Undo that&rdquo; takes back the last thing.
        </LearnMore>}
      </div>
    </div>,
    document.body,
  )
}
