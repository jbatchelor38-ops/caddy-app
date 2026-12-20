import { useState } from 'react'
import type { ReactNode } from 'react'

/**
 * A footnote that says one short thing, with the details behind "Learn more".
 * Keeps help text to a line, so the page isn't walls of small grey text.
 */
export function LearnMore({ short, children, className = 'footnote' }: { short: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <p className={className}>
      {short}{' '}
      {open ? children : (
        <button type="button" className="inline-link learn-more" onClick={() => setOpen(true)}>Learn more</button>
      )}
    </p>
  )
}
