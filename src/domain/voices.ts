/**
 * Picks the most natural English voice a phone offers to web pages.
 *
 * iPhones list dozens of voices, in alphabetical order, and the early ones
 * are novelty and retro voices (Albert, Bad News, Eddy, Fred, Grandpa...),
 * which sound like an old speech synthesizer. So rank them instead: the
 * downloaded Premium and Enhanced voices first, then the everyday ones
 * Siri-era iPhones ship with (Samantha, Ava, Evan...), never the novelty ones.
 */

/** The parts of a SpeechSynthesisVoice this needs (so it tests without a browser). */
export interface VoiceInfo {
  name: string
  lang: string
  voiceURI: string
  localService: boolean
}

/** Joke, retro and robot voices. None of these should ever read the caddy. */
const NOVELTY = new Set(
  [
    // Apple novelty voices
    'albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'good news', 'jester', 'organ',
    'pipe organ', 'superstar', 'trinoids', 'whisper', 'wobble', 'zarvox', 'deranged', 'hysterical',
    // Apple's older and robotic-sounding voices
    'fred', 'junior', 'kathy', 'ralph', 'princess', 'agnes', 'bruce', 'vicki', 'victoria',
    // Eloquence voices (the old synthesizer sound)
    'eddy', 'flo', 'grandma', 'grandpa', 'reed', 'rocko', 'sandy', 'shelley',
  ],
)

/** Voices that sound like a person, best first. */
const NATURAL = [
  'ava', 'zoe', 'evan', 'nathan', 'joelle', 'noelle', 'tom', 'allison', 'susan', 'samantha', 'alex',
  'aaron', 'nicky', 'serena', 'daniel', 'kate', 'oliver', 'arthur', 'martha', 'karen', 'lee', 'catherine',
  'gordon', 'moira', 'fiona', 'tessa', 'rishi',
]

/** "Ava (Premium)" or "Eddy (English (US))" → "ava", "eddy". */
export function baseName(v: Pick<VoiceInfo, 'name'>): string {
  return v.name.toLowerCase().replace(/\(.*$/, '').trim()
}

export function isNovelty(v: Pick<VoiceInfo, 'name' | 'voiceURI'>): boolean {
  const uri = v.voiceURI.toLowerCase()
  return NOVELTY.has(baseName(v)) || uri.includes('eloquence')
}

/** Higher is more natural. Novelty voices score below zero. */
export function voiceScore(v: VoiceInfo): number {
  if (!v.lang.toLowerCase().replace('_', '-').startsWith('en')) return -100
  if (isNovelty(v)) return -50
  const text = `${v.name} ${v.voiceURI}`.toLowerCase()
  let s = 0
  if (text.includes('premium')) s += 50
  else if (text.includes('enhanced')) s += 40
  if (text.includes('siri')) s += 35
  // Chrome and Edge's online voices are the natural-sounding ones there.
  if (/google us english|natural|neural/.test(text)) s += 30
  const i = NATURAL.indexOf(baseName(v))
  if (i >= 0) s += 25 - i * 0.5
  const lang = v.lang.toLowerCase().replace('_', '-')
  if (lang === 'en-us') s += 10
  else if (lang === 'en-gb' || lang === 'en-au' || lang === 'en-ie') s += 6
  else s += 3
  if (v.localService) s += 2
  return s
}

/** English voices worth offering, best first. */
export function rankVoices<V extends VoiceInfo>(voices: readonly V[]): V[] {
  return voices
    .map((v) => ({ v, s: voiceScore(v) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.v.name.localeCompare(b.v.name))
    .map((x) => x.v)
}

/** The chosen voice if the phone still has it, otherwise the best one. */
export function chooseVoice<V extends VoiceInfo>(voices: readonly V[], wantedURI?: string): V | undefined {
  const ranked = rankVoices(voices)
  return (wantedURI ? ranked.find((v) => v.voiceURI === wantedURI) : undefined) ?? ranked[0]
}

/** A short label for the picker: "Ava, Premium, US". */
export function voiceLabel(v: VoiceInfo): string {
  const name = v.name.replace(/\s*\(.*$/, '').trim() || v.name
  const text = `${v.name} ${v.voiceURI}`.toLowerCase()
  const quality = text.includes('premium') ? 'Premium' : text.includes('enhanced') ? 'Enhanced' : text.includes('siri') ? 'Siri' : ''
  const region: Record<string, string> = { 'en-us': 'US', 'en-gb': 'UK', 'en-au': 'Australia', 'en-ie': 'Ireland', 'en-in': 'India', 'en-za': 'South Africa', 'en-ca': 'Canada', 'en-nz': 'New Zealand' }
  const where = region[v.lang.toLowerCase().replace('_', '-')] ?? v.lang
  return [name, quality, where].filter(Boolean).join(', ')
}
