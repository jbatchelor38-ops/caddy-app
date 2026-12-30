import { useEffect, useRef, useState } from 'react'
import { MAX_NOTE } from '../domain/caddyLog'
import type { SavedNote } from '../state/spokenNote'

/** A note that's already saved, in the words it was heard in, with one tap to fix it, drop it, or ask it instead. */
export function SavedNoteCard({ note, onEdit, onUndo, onAsk }: {
  note: SavedNote
  onEdit: (text: string) => void
  onUndo: () => void
  /** It was a question after all. */
  onAsk: () => void
}) {
  const [draft, setDraft] = useState<string>()
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])
  if (draft !== undefined) {
    return (
      <section ref={card} className="card saved-note" aria-label="Edit the note">
        <h3 className="card-title">Edit Note</h3>
        <textarea className="told-note" aria-label="Note" rows={3} maxLength={MAX_NOTE} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="btn-row">
          <button className="btn-filled" disabled={!draft.trim()} onClick={() => onEdit(draft)}>Save</button>
          <button className="btn-tinted" onClick={() => setDraft(undefined)}>Cancel</button>
        </div>
      </section>
    )
  }
  return (
    <section ref={card} className="card saved-note" aria-label="Note saved">
      <div className="stack" role="status">
        <h3 className="card-title">Note Saved</h3>
        <p className="body">&ldquo;{note.words}&rdquo;</p>
        <span className="secondary small">{note.about}</span>
        {note.also && <span className="secondary small">{note.also}</span>}
      </div>
      <div className="btn-row">
        <button className="btn-tinted" onClick={onUndo}>Undo</button>
        <button className="btn-tinted" onClick={() => setDraft(note.words)}>Edit</button>
      </div>
      <button className="text-btn" onClick={onAsk}>I Was Asking a Question</button>
    </section>
  )
}
