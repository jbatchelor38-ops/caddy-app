import type { ReactNode } from 'react'

/** A friendly card for a screen with nothing to show yet. */
export function EmptyState(props: { icon: ReactNode; title: string; children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <section className="empty-state group">
      <div className="empty-icon" aria-hidden="true">{props.icon}</div>
      <h2>{props.title}</h2>
      <div className="empty-body">{props.children}</div>
      {props.action && props.onAction && (
        <button className="btn-filled" onClick={props.onAction}>{props.action}</button>
      )}
    </section>
  )
}
