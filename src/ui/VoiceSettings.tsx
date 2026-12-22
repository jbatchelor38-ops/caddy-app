import { useState } from 'react'
import { readVoicePrefs, saveVoicePrefs, speak, stopSpeaking, synth, useVoices, type SpeechSpeed, type VoicePrefs } from '../platform/speech'
import { chooseVoice, voiceLabel } from '../domain/voices'

const SAMPLE = '7 Iron. Plays like 152 yd, into a light breeze. Aim at the middle of the green, the miss is short.'

/** Settings: which of the phone's voices reads the caddy, how fast, and a sample to hear it. */
export function VoiceSettings() {
  const voices = useVoices()
  const [prefs, setPrefs] = useState<VoicePrefs>(readVoicePrefs)
  if (!synth()) return null
  const current = chooseVoice(voices, prefs.voiceURI)
  const change = (p: Partial<VoicePrefs>, sample = true) => {
    const next = { ...prefs, ...p }
    setPrefs(next)
    saveVoicePrefs(next)
    if (sample) speak(SAMPLE, { prefs: next })
  }
  return (
    <>
      <span className="group-label">Caddy voice</span>
      <div className="group">
        <label className="row-item">
          <span>Voice</span>
          <select
            value={current?.voiceURI ?? ''}
            onChange={(e) => change({ voiceURI: e.target.value || undefined })}
            disabled={voices.length === 0}
          >
            {voices.length === 0 && <option value="">iPhone default</option>}
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>{voiceLabel(v)}</option>
            ))}
          </select>
        </label>
        <div className="row-item">
          <span>Speed</span>
          <div className="segmented compact" role="group" aria-label="Speed">
            {([
              ['slow', 'Slower'],
              ['normal', 'Normal'],
              ['fast', 'Faster'],
            ] as [SpeechSpeed, string][]).map(([v, label]) => (
              <button key={v} type="button" aria-pressed={prefs.speed === v} onClick={() => change({ speed: v })}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="row-item">
          <span>Answer aloud when I talk</span>
          <span className="switch">
            <input type="checkbox" checked={Boolean(prefs.answers)} onChange={(e) => change({ answers: e.target.checked || undefined }, false)} />
          </span>
        </label>
        <div className="row-item">
          <span>Hear a sample</span>
          <span style={{ display: 'flex', gap: 20 }}>
            <button type="button" className="text-btn strong" onClick={() => speak(SAMPLE, { prefs })}>Listen</button>
            <button type="button" className="text-btn" onClick={stopSpeaking}>Stop</button>
          </span>
        </div>
      </div>
      <p className="footnote">
        The caddy picks the most natural voice on your phone. For the best one, free: on your iPhone go to
        Settings, Accessibility, Spoken Content, Voices, English, and download a Premium or Enhanced voice
        such as Ava, Zoe or Evan. Then come back here and pick it. Some iPhone versions don't share every
        downloaded voice with web apps, so if it isn't listed, Samantha or Ava is the next best.
      </p>
    </>
  )
}
