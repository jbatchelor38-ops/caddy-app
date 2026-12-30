import { voicePhrases } from '../domain/voicePhrases'
import type { VoiceTrouble } from '../platform/voice/voice'
import type { AppData } from '../state/data'

/** What to listen for: how golfers talk, plus your own clubs and courses. */
export const phrasesFor = (d: AppData): string[] =>
  voicePhrases({ clubs: d.bag.filter((c) => c.enabled).map((c) => c.name), places: d.courses.flatMap((c) => c.nines.map((n) => n.name)) })

/** Why it stopped, and what to do about it. */
export const VOICE_TROUBLE: Record<Exclude<VoiceTrouble, 'replaced'>, string> = {
  denied: 'The microphone is off for Caddy. Close and reopen the app and tap Allow, or check Settings, Apps, Safari, Microphone. You can type it for now.',
  'no-mic': 'I can\u2019t find a microphone. If you\u2019re using headphones, reconnect them, or type it instead.',
  busy: 'Something else is using the microphone, maybe a call. Try again when it\u2019s done, or type it.',
  'no-sound': 'The microphone is on, but your phone isn\u2019t passing on any sound. Close the app and open it again, or type it.',
  interrupted: 'Something interrupted the microphone. Tap it to try again.',
  silent: 'I didn\u2019t hear anything. Tap the microphone and try again, or type it.',
  unclear: 'I heard you but couldn\u2019t make out the words. Try again a little closer to the phone, or type it.',
  engine: 'I couldn\u2019t turn that into words. Tap the microphone to try again, or type it.',
  background: 'I stopped listening when you left the app. Tap the microphone to start again.',
}
