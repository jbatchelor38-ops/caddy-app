import { useEffect, useState } from 'react'
import { sayable } from '../domain/sayable'
import { SpeakerIcon, StopIcon } from './icons'

const synth = (): SpeechSynthesis | undefined => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined)

/** An English voice from the phone, preferring one on the device (works offline). */
function pickVoice(s: SpeechSynthesis): SpeechSynthesisVoice | undefined {
  const en = s.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'))
  return en.find((v) => v.localService && v.lang === 'en-US') ?? en.find((v) => v.localService) ?? en[0]
}

/**
 * Reads text aloud with the phone's own voice (the free Web Speech API, no
 * account, nothing sent anywhere by the app). Tapping again stops it.
 */
export function SpeakButton({ text, label = 'Read it out' }: { text: string; label?: string }) {
  const [speaking, setSpeaking] = useState(false)
  // Stop talking when this leaves the screen.
  useEffect(() => () => synth()?.cancel(), [])
  const s = synth()
  if (!s || !text) return null
  const toggle = () => {
    s.cancel()
    if (speaking) {
      setSpeaking(false)
      return
    }
    const u = new SpeechSynthesisUtterance(sayable(text))
    const v = pickVoice(s)
    if (v) u.voice = v
    u.lang = v?.lang ?? 'en-US'
    u.onend = () => setSpeaking(false)
    u.onerror = () => setSpeaking(false)
    setSpeaking(true)
    s.speak(u)
  }
  return (
    <button type="button" className="speak-btn" onClick={toggle} aria-label={speaking ? 'Stop reading' : label} aria-pressed={speaking}>
      {speaking ? <StopIcon /> : <SpeakerIcon />}
      <span>{speaking ? 'Stop' : label}</span>
    </button>
  )
}
