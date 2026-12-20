import { describe, expect, it } from 'vitest'
import { chooseVoice, rankVoices, voiceLabel, type VoiceInfo } from '../domain/voices'

const v = (name: string, lang = 'en-US', voiceURI = `com.apple.voice.compact.${lang}.${name}`, localService = true): VoiceInfo => ({ name, lang, voiceURI, localService })

// Roughly what an iPhone lists to Safari, in its alphabetical order.
const IPHONE = [
  v('Albert', 'en-US', 'com.apple.speech.synthesis.voice.Albert'),
  v('Bad News', 'en-US', 'com.apple.speech.synthesis.voice.BadNews'),
  v('Daniel', 'en-GB'),
  v('Eddy (English (US))', 'en-US', 'com.apple.eloquence.en-US.Eddy'),
  v('Fred', 'en-US', 'com.apple.speech.synthesis.voice.Fred'),
  v('Grandpa (English (US))', 'en-US', 'com.apple.eloquence.en-US.Grandpa'),
  v('Samantha'),
  v('Thomas', 'fr-FR'),
  v('Zarvox', 'en-US', 'com.apple.speech.synthesis.voice.Zarvox'),
]

describe('picking the caddy voice', () => {
  it('never picks a robot or novelty voice, even when it is listed first', () => {
    const names = rankVoices(IPHONE).map((x) => x.name)
    expect(names).toEqual(['Samantha', 'Daniel'])
    expect(chooseVoice(IPHONE)?.name).toBe('Samantha')
  })

  it('prefers a downloaded Premium or Enhanced voice', () => {
    const list = [...IPHONE, v('Ava (Enhanced)', 'en-US', 'com.apple.voice.enhanced.en-US.Ava'), v('Zoe (Premium)', 'en-US', 'com.apple.voice.premium.en-US.Zoe')]
    expect(rankVoices(list).slice(0, 3).map((x) => x.name)).toEqual(['Zoe (Premium)', 'Ava (Enhanced)', 'Samantha'])
  })

  it('keeps the voice you picked, and falls back when the phone no longer has it', () => {
    expect(chooseVoice(IPHONE, IPHONE[2].voiceURI)?.name).toBe('Daniel')
    expect(chooseVoice(IPHONE, 'gone')?.name).toBe('Samantha')
    expect(chooseVoice(IPHONE, IPHONE[0].voiceURI)?.name).toBe('Samantha')
  })

  it('labels voices plainly', () => {
    expect(voiceLabel(v('Zoe (Premium)', 'en-US', 'com.apple.voice.premium.en-US.Zoe'))).toBe('Zoe, Premium, US')
    expect(voiceLabel(v('Daniel', 'en-GB'))).toBe('Daniel, UK')
  })
})
