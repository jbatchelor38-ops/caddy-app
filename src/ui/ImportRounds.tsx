import { useRef, useState } from 'react'
import { findRounds, onlyPlayer, readJson } from '../data/importAny'
import type { FoundRounds } from '../data/importAny'
import { mergeImport } from '../data/import18birdies'
import { addPlayedCourses } from '../data/playedCourses'
import { totalOnly } from '../state/imported'
import { useStore } from '../state/store'
import { signedPar } from './format'
import { LearnMore } from './LearnMore'
import { UndoCard } from './UndoCard'

const MAX_FILE_BYTES = 50 * 1024 * 1024
/** Rounds listed to look over before they're saved. */
const SHOWN = 5

/** What was found opens under the button, which can be below the screen: bring it up. */
const showIt = (e: HTMLElement | null) => e?.scrollIntoView({ block: 'nearest' })

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

/** Import past rounds from any .json file. Lives in Courses & Settings, and in the welcome, which explains it itself. */
export function ImportRounds({ explained = false }: { explained?: boolean }) {
  const { data, update } = useStore()
  const input = useRef<HTMLInputElement>(null)
  const [found, setFound] = useState<FoundRounds>()
  const [msg, setMsg] = useState('')
  const [reading, setReading] = useState(false)
  const [undo, setUndo] = useState<{ text: string; rounds: string[]; shots: string[]; courses: string[] }>()

  const load = async (f: File) => {
    setMsg('')
    setFound(undefined)
    setUndo(undefined)
    if (f.size > MAX_FILE_BYTES) return setMsg('That file is too big. The most the app can read is 50 MB.')
    setReading(true)
    try {
      const text = await f.text()
      // Let "Looking for rounds" show before a big file holds the screen up.
      await new Promise((r) => setTimeout(r, 30))
      setFound(findRounds(readJson(text), data.bag))
    } catch (e) {
      setMsg((e as Error).message)
    }
    setReading(false)
  }

  const save = (imp: FoundRounds) => {
    // Count against what's saved now; the update merges the same way.
    const added = mergeImport(data, imp)
    const courses = addPlayedCourses(data.courses, added.data.history, added.data.shots)
    update((d) => {
      const merged = mergeImport(d, imp).data
      return { ...merged, courses: addPlayedCourses(merged.courses, merged.history, merged.shots) }
    })
    setFound(undefined)
    if (!added.rounds && !added.shots) return setMsg('Those rounds were already here, so nothing changed.')
    const had = { rounds: new Set(data.history.map((h) => h.id)), shots: new Set(data.shots.map((s) => s.id)), courses: new Set(data.courses.map((c) => c.id)) }
    const fresh = <T extends { id: string }>(list: T[], old: Set<string>) => list.filter((x) => !old.has(x.id)).map((x) => x.id)
    const newCourses = fresh(courses, had.courses)
    const parts = [count(added.rounds, 'round'), ...(added.shots ? [count(added.shots, 'shot')] : []), ...(newCourses.length ? [count(newCourses.length, 'course')] : [])]
    setUndo({ text: `Added ${parts.join(', ')}. Save a backup so they’re safe.`, rounds: fresh(added.data.history, had.rounds), shots: fresh(added.data.shots, had.shots), courses: newCourses })
  }

  const takeBack = () => {
    if (!undo) return
    const [rounds, shots, courses] = [new Set(undo.rounds), new Set(undo.shots), new Set(undo.courses)]
    update((d) => ({
      ...d,
      history: d.history.filter((h) => !rounds.has(h.id)),
      shots: d.shots.filter((s) => !shots.has(s.id)),
      // A course played on since then stays.
      courses: d.courses.filter((c) => !courses.has(c.id) || d.rounds.some((r) => r.courseId === c.id)),
    }))
    setUndo(undefined)
    setMsg('Those rounds were taken off again.')
  }

  // Already imported: say so, so it's clear the app remembers.
  const imported = data.history.length
  const importedShots = data.shots.filter((s) => s.source === '18birdies').length
  const lastImport = data.history.reduce((m, h) => Math.max(m, h.importedAt ?? 0), 0)

  return (
    <>
      {!explained && <span className="group-label">Import Rounds</span>}
      {explained ? null : imported > 0 ? (
        <LearnMore short={<b>{count(imported, 'round')}{importedShots ? ` and ${count(importedShots, 'shot')}` : ''} imported{lastImport ? `, last on ${day(lastImport)}` : ''}.</b>}>
          They&rsquo;re saved in this app on this device, so there&rsquo;s no need to import again unless you have new
          rounds to add. Each device (and Safari versus the Home Screen app) keeps its own copy: use
          Save Backup and Restore to move them.
        </LearnMore>
      ) : (
        <LearnMore short="Bring in your past rounds from a .json file: 18Birdies, or any other golf app that gives you one.">
          For 18Birdies, go to 18birdies.com/download-account-data, sign in and tap Request My Data. For another app, look
          for Export or Download My Data in its settings. The file is read on this phone, and you see what was found
          before it&rsquo;s saved. Names, friends and chats in it aren&rsquo;t kept.
        </LearnMore>
      )}
      <button className="btn-tinted" disabled={reading} onClick={() => input.current?.click()}>{reading ? 'Looking for Rounds…' : imported ? 'Import More Rounds' : 'Choose a .json File'}</button>
      <input
        ref={input}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void load(f)
        }}
      />
      {found && (found.players.length ? (
        <div ref={showIt} className="group import-found" role="group" aria-label="Whose rounds are these?">
          <p className="import-ask">This file has rounds for more than one golfer. Which one is you?</p>
          {found.players.map((p) => (
            <button key={p} className="row-item link" onClick={() => setFound(onlyPlayer(found, p))}>
              <span>{p}</span>
              <span className="secondary">{count(Object.values(found.playerOf).filter((x) => x === p).length, 'round')}</span>
            </button>
          ))}
          <button className="row-item" onClick={() => setFound(undefined)}>Cancel</button>
        </div>
      ) : (
        <Preview found={found} onSave={() => save(found)} onCancel={() => setFound(undefined)} />
      ))}
      {undo && <UndoCard text={undo.text} onUndo={takeBack} />}
      {msg && <p className="footnote" role="status">{msg}</p>}
    </>
  )
}

/** What was found, to check against what you remember before it's saved. */
function Preview({ found, onSave, onCancel }: { found: FoundRounds; onSave: () => void; onCancel: () => void }) {
  const { history: all } = found
  const newest = [...all].sort((a, b) => b.at - a.at)
  const tracked = all.filter((h) => h.fairways || h.greens || h.putts !== undefined).length
  const totals = all.filter(totalOnly).length
  const notes = [
    tracked ? `${tracked === all.length ? 'All' : tracked} with fairways, greens or putts.` : '',
    found.shots.length ? `${count(found.shots.length, 'tracked shot')}.` : '',
    totals ? `${totals === all.length ? 'These have' : `${totals} ${totals === 1 ? 'has' : 'have'}`} a total but no score for each hole.` : '',
    found.assumed18 ? `The file doesn’t say how many holes ${found.assumed18 === 1 ? 'one round' : `${found.assumed18} rounds`} had, so ${found.assumed18 === 1 ? 'it’s' : 'they’re'} counted as 18.` : '',
    found.monthFirst ? 'Dates are read month first, so 3/4 is March 4.' : '',
    found.skipped ? `${count(found.skipped, 'round')} couldn’t be read and ${found.skipped === 1 ? 'is' : 'are'} left out.` : '',
    found.unmatchedClubs.length ? `Not in your bag: ${found.unmatchedClubs.join(', ')}. Those shots are kept under their own name.` : '',
  ].filter(Boolean)
  return (
    <div ref={showIt} className="group import-found" role="group" aria-label="Rounds found">
      <p className="import-ask">
        <b>Found {count(all.length, 'round')}.</b> {found.from === 'file' ? 'Do these look right?' : `They run from ${day(found.firstAt!)} to ${day(found.lastAt!)}.`}
      </p>
      {newest.slice(0, SHOWN).map((h) => (
        <div key={h.id} className="row-item">
          <span className="stack">
            <span>{h.courseName}</span>
            <span className="secondary small">{day(h.at)} · {h.holeStrokes.length} holes</span>
          </span>
          <span className="history-score">
            <b>{h.strokes || '–'}</b>
            {h.toPar !== undefined && <span className="secondary small">{signedPar(h.toPar)}</span>}
          </span>
        </div>
      ))}
      <div className="confirm">
        {(all.length > SHOWN || notes.length > 0) && (
          <p className="secondary small">{all.length > SHOWN ? `And ${all.length - SHOWN} more, back to ${day(found.firstAt!)}. ` : ''}{notes.join(' ')}</p>
        )}
        <div className="btn-row">
          <button className="btn-filled" onClick={onSave}>Add {count(all.length, 'Round')}</button>
          <button className="btn-tinted" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
