/**
 * Whose turn it is when you talk back and forth. The caddy only listens
 * again after it has said something back, and each way out is a full stop:
 * you say you're done, you go quiet, or it misses you twice running. So it
 * can never sit there listening to the next group.
 */
export interface Talk {
  /** Times in a row it couldn't make sense of what it heard. */
  misses: number
  /** This turn began by itself, not with a tap, so it may have heard someone else. */
  auto: boolean
  /** It's waiting for a yes or a no. */
  asking?: boolean
}
export type Heard = 'answered' | 'asked' | 'finished' | 'missed'

export const MOST_MISSES = 2
export const startTalk = (): Talk => ({ misses: 0, auto: false })

/** The next turn, or nothing when the conversation is over. `asked`: the caddy needs a yes or a pick. */
export function nextTurn(t: Talk, heard: Heard): Talk | undefined {
  if (heard === 'finished') return undefined
  const misses = heard === 'missed' ? t.misses + 1 : 0
  return misses >= MOST_MISSES ? undefined : { misses, auto: true, ...(heard === 'asked' || (heard === 'missed' && t.asking) ? { asking: true } : {}) }
}

/** Lines read out for a list, where one alone would make no sense. */
const LIST_LINES = 3

/**
 * How much of an answer is said in a conversation: the answer and the first
 * reason, or just the answer with `brief` on. The screen has it all, and "tell me more" reads the rest.
 */
export function sayShort(a: { text: string; lines?: string[]; follow?: string[]; unsure?: boolean }, { whole = false, brief = false } = {}): string {
  const lines = a.lines ?? []
  if (a.unsure) return /Did you mean one of these\?$/.test(a.text) && a.follow?.[0] ? a.text.replace(/one of these\?$/, `\u201c${a.follow[0]}\u201d`) : a.text
  if (whole) return [a.text, ...lines].join(' ')
  if (a.text.endsWith(':')) return [a.text, ...lines.slice(0, LIST_LINES), ...(lines.length > LIST_LINES ? ['The rest is on the screen.'] : [])].join(' ')
  return [a.text, ...lines.slice(0, brief ? 0 : 1)].join(' ')
}
