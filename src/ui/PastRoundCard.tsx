import { useState } from 'react'
import type { PastRound } from '../domain/types'
import { roundShape } from '../domain/roundShape'
import { roundHoles } from '../domain/scoring'
import { parsAreReal } from '../state/courseLibrary'
import type { AppData } from '../state/data'
import { asRound, keptTwice, pastPutts, setSeparate, sourceName, totalOnly } from '../state/imported'
import { pastToPar } from '../state/stats'
import { useStore } from '../state/store'
import { Card } from './CardGrid'
import { signedPar } from './format'
import { ChevronLeft, ChevronRight } from './icons'
import { LearnMore } from './LearnMore'
import { DetailsEditor, StrokesCard } from './RoundDetails'
import { RoundShape } from './RoundShape'
import { UndoCard } from './UndoCard'

/** The hole-by-hole card for a round imported from a file. */
export function PastRoundCard({ past, onBack }: { past: PastRound; onBack: () => void }) {
  const { data, update } = useStore()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editing, setEditing] = useState(false)
  const [undo, setUndo] = useState<{ text: string; back: (d: AppData) => AppData }>()
  const n = past.holeStrokes.length
  const played = past.holeStrokes.filter((h) => h !== null).length
  const frac = (m: PastRound['fairways']) => (m && m.tracked ? `${m.hit}/${m.tracked}` : '–')
  const round = asRound(data, past)
  const course = round && data.courses.find((c) => c.id === round.courseId)
  const over = pastToPar(data, past)
  const twin = keptTwice(data).get(past.id)

  if (editing) {
    return <DetailsEditor past={past} onDone={(u) => { setUndo(u); setEditing(false) }} />
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Back</button></div>
        <div className="title-row">
          <div className="stack">
            <h1 className="large-title">Scorecard</h1>
            <span className="secondary">
              {round?.courseName ?? past.courseName}, {new Date(past.at).toLocaleDateString()}
            </span>
          </div>
          <div className="stack end">
            <span className="to-par">{over !== undefined ? signedPar(over) : past.strokes}</span>
            <span className="secondary small">{totalOnly(past) ? `${n} holes, total only` : played < n ? `${played} of ${n} holes` : `${n} holes`}</span>
          </div>
        </div>
      </header>

      {undo && <UndoCard text={undo.text} onUndo={() => { update(undo.back); setUndo(undefined) }} />}

      {twin && (
        <div className="group confirm">
          <p>This looks like the round you kept in the app that day, so only the app&rsquo;s copy counts in your stats and handicap.</p>
          <button className="btn-tinted" onClick={() => update((d) => setSeparate(d, past.id, true))}>It&rsquo;s a Different Round</button>
        </div>
      )}

      {round && parsAreReal(round, course) && !totalOnly(past) && <div className="group round-hero"><RoundShape shape={roundShape(roundHoles(round, course), round.scores)} /></div>}
      {round && parsAreReal(round, course) ? <Card round={round} course={course} putts={false} /> : totalOnly(past) ? null : <StrokesCard past={past} />}

      <div className="group stats four">
        <div><span>Total</span><b>{past.strokes || '–'}</b></div>
        <div><span>Putts</span><b>{pastPutts(past) ?? '–'}</b></div>
        <div><span>Fairways</span><b>{frac(past.fairways)}</b></div>
        <div><span>Greens</span><b>{frac(past.greens)}</b></div>
      </div>

      {(n === 9 || n === 18) && !totalOnly(past) && (
        <div className="group">
          <button className="row-item link" onClick={() => setEditing(true)}>
            <span className="stack">
              <span>{round ? 'Edit Details' : 'Add Details'}</span>
              <span className="secondary small">
                {round ? `${round.nineOrder.map((i) => course?.nines[i]?.name).join(' / ')}, ${round.tee} tees` : 'Which nines and tees you played'}
              </span>
            </span>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
      {totalOnly(past) ? (
        <p className="footnote">
          Imported from your file, which had the total but no score for each hole. It counts in your scoring average
          {past.handicap !== undefined ? `, and toward your handicap at the ${past.handicap.toFixed(1)} your file gives it` : ', but not in your handicap'}.
        </p>
      ) : (
        <LearnMore short={`Imported from ${sourceName(past)}, with the strokes on each hole. Putts, fairways and greens are round totals.`}>
          The nines and tees you played weren&rsquo;t read from the file. Once you add them, the round has pars,
          counts in your hole averages, and is scored for your handicap with the ratings on the course page.
          {past.handicap !== undefined ? ` ${past.source === 'file' ? 'Your file' : '18Birdies'} scored this round ${past.handicap.toFixed(1)} for your handicap.` : ''}
        </LearnMore>
      )}

      <div className="group spaced">
        {past.separate && (
          <button className="row-item" onClick={() => update((d) => setSeparate(d, past.id, false))}>Same as the App Round That Day</button>
        )}
        {confirmDelete ? (
          <div className="confirm">
            <p>Delete this imported round for good? Importing the same file again brings it back{past.details ? ', without the details you added' : ''}.</p>
            <div className="btn-row">
              <button
                className="btn-destructive"
                onClick={() => {
                  update((d) => ({ ...d, history: d.history.filter((h) => h.id !== past.id) }))
                  onBack()
                }}
              >Delete</button>
              <button className="btn-tinted" onClick={() => setConfirmDelete(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button className="row-item destructive" onClick={() => setConfirmDelete(true)}>Delete Round</button>
        )}
      </div>
    </div>
  )
}
