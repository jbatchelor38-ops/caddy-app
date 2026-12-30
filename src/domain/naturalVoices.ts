/** The natural voices, by their place in the download. The names are the ones their makers use. */
export const NATURAL_VOICES = [
  { id: 'alex', name: 'Alex', at: 5 },
  { id: 'james', name: 'James', at: 6 },
  { id: 'robert', name: 'Robert', at: 7 },
  { id: 'sam', name: 'Sam', at: 8 },
  { id: 'daniel', name: 'Daniel', at: 9 },
  { id: 'sarah', name: 'Sarah', at: 0 },
  { id: 'lily', name: 'Lily', at: 1 },
  { id: 'jessica', name: 'Jessica', at: 2 },
  { id: 'olivia', name: 'Olivia', at: 3 },
  { id: 'emily', name: 'Emily', at: 4 },
] as const

export type NaturalId = (typeof NATURAL_VOICES)[number]['id']
/** The clearest of the men on caddy lines, checked with speech-to-text. */
export const FIRST_NATURAL: NaturalId = 'robert'
export const isNaturalId = (v: unknown): v is NaturalId => NATURAL_VOICES.some((n) => n.id === v)
