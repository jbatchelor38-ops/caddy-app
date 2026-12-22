/** Says what just changed, with a button to take it back. */
export function UndoCard({ text, onUndo }: { text: string; onUndo: () => void }) {
  return (
    <div className="group undo-row" role="status">
      <span>{text}</span>
      <button className="btn-small" onClick={onUndo}>Undo</button>
    </div>
  )
}
