/**
 * Turns caddy text into something a phone's voice reads well: "PW" as
 * "pitching wedge", "150 yd" as "150 yards", no symbols it would spell out.
 */
const WORDS: [RegExp, string | ((...m: string[]) => string)][] = [
  [/\bPW\b/g, 'pitching wedge'],
  [/\bGW\b/g, 'gap wedge'],
  [/\bAW\b/g, 'gap wedge'],
  [/\bSW\b/g, 'sand wedge'],
  [/\bLW\b/g, 'lob wedge'],
  [/\bOB\b/g, 'out of bounds'],
  [/(\d)\s?yd\b/g, '$1 yards'],
  [/(\d)\s?m\b/g, '$1 meters'],
  [/(\d)\s?ft\b/g, '$1 feet'],
  [/(\d+)\s?[–-]\s?(\d+)/g, '$1 to $2'],
  [/\u2212(\d)/g, 'minus $1'],
  [/\+(\d)/g, 'plus $1'],
  [/±/g, 'plus or minus '],
  [/(\d+)°/g, '$1 degree'],
  [/(\d)\s?%/g, '$1 percent'],
  [/\bvs\.?(?=\s)/gi, 'versus'],
  [/\s&\s/g, ' and '],
  [/[→⇒]/g, ', then '],
  // Asides in brackets become a spoken pause, not a run-on.
  [/\s*\(([^)]*)\)\s*([.,!?]?)/g, (_m: string, inner: string, end: string) => `, ${inner}${end || ','} `],
  [/[:;]/g, ','],
  [/[“”"]/g, ''],
  [/\s*[–—]\s*/g, ', '],
  [/,\s*([.,!?])/g, '$1'],
]

export function sayable(text: string): string {
  let s = text
  for (const [re, to] of WORDS) s = s.replace(re, to as string)
  return s.replace(/\s+/g, ' ').replace(/,\s*$/, '.').trim()
}
