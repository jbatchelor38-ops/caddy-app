/**
 * Spells numbers out the way a caddy says them: 178 is "one seventy-eight",
 * 105 is "one oh five". The natural voice trips over digits, so it's given
 * words. (The phone's own voices read digits fine by themselves.)
 */
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const NTH: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }

const small = (n: number): string => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''))
/** The last two digits after a hundred: "oh five", "ten", "seventy-eight". */
const tail = (n: number) => (n < 10 ? `oh ${ONES[n]}` : small(n))

function whole(n: number): string {
  if (n < 100) return small(n)
  if (n < 1000) return n % 100 ? `${ONES[Math.floor(n / 100)]} ${tail(n % 100)}` : `${ONES[n / 100]} hundred`
  const t = Math.floor(n / 1000)
  const h = Math.floor((n % 1000) / 100)
  const r = n % 100
  return [`${whole(t)} thousand`, h ? `${ONES[h]} hundred` : '', r ? small(r) : ''].filter(Boolean).join(' ')
}

function nth(n: number): string {
  const words = whole(n)
  const cut = Math.max(words.lastIndexOf(' '), words.lastIndexOf('-')) + 1
  const last = words.slice(cut)
  return words.slice(0, cut) + (NTH[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`))
}

export function numbersAsWords(text: string): string {
  return text
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\b(\d{1,3})(?:st|nd|rd|th)\b/g, (_m, n: string) => nth(Number(n)))
    // A year, not a yardage.
    .replace(/\b(19|20)(\d\d)\b(?!\.\d| (?:yards|meters|feet))/g, (m, a: string, b: string) => (b === '00' ? whole(Number(m)) : a === '20' && b < '10' ? `two thousand ${small(Number(b))}` : `${small(Number(a))} ${tail(Number(b))}`))
    .replace(/(\d+)\.(\d+)/g, (_m, a: string, b: string) => `${whole(Number(a))} point ${[...b].map((d) => ONES[Number(d)]).join(' ')}`)
    .replace(/\d+/g, (n) => (n.length > 6 ? [...n].map((d) => ONES[Number(d)]).join(' ') : whole(Number(n))))
}

/** Past this a first sentence takes long enough to work out that you'd notice the wait. */
const LONG = 70

/**
 * Cuts an answer into the pieces the natural voice works out one at a time,
 * so it can start talking as soon as it has the first one. A long opening
 * sentence is cut at a comma, where there'd be a pause anyway.
 */
export function spokenPieces(text: string): string[] {
  const pieces = (text.match(/[^.!?]+(?:[.!?]+["')\u201d]*|$)/g) ?? []).map((s) => s.trim()).filter((s) => /[a-z]/i.test(s))
  const first = pieces[0]
  if (!first || first.length <= LONG) return pieces
  const at = first.indexOf(', ', 15)
  return at < 0 || at > first.length - 15 ? pieces : [first.slice(0, at + 1), first.slice(at + 2), ...pieces.slice(1)]
}
