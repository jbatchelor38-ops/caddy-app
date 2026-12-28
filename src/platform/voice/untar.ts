/** The files in a plain tar archive. Enough for the speech pack, which this app makes itself. */
export function* untar(tar: Uint8Array): Generator<{ name: string; data: Uint8Array }> {
  const text = (at: number, len: number) => {
    let s = ''
    for (let i = at; i < at + len && tar[i]; i++) s += String.fromCharCode(tar[i])
    return s
  }
  for (let at = 0; at + 512 <= tar.length && tar[at]; ) {
    const size = parseInt(text(at + 124, 12).trim() || '0', 8)
    const kind = tar[at + 156]
    // '0' or nothing is a file; folders are made as files need them.
    if (kind === 48 || kind === 0) yield { name: text(at, 100), data: tar.subarray(at + 512, at + 512 + size) }
    at += 512 + Math.ceil(size / 512) * 512
  }
}
