import { useEffect, useState } from 'react'
import { speak, stopSpeaking, synth } from '../platform/speech'
import { SpeakerIcon, StopIcon } from './icons'

/**
 * Reads text aloud with the voice picked in Settings (the most natural one
 * on the phone by default). Tapping again stops it.
 */
export function SpeakButton({ text, label = 'Read it out' }: { text: string; label?: string }) {
  const [speaking, setSpeaking] = useState(false)
  // Stop talking when this leaves the screen.
  useEffect(() => () => stopSpeaking(), [])
  if (!synth() || !text) return null
  const toggle = () => {
    if (speaking) {
      stopSpeaking()
      setSpeaking(false)
      return
    }
    if (speak(text, { onEnd: () => setSpeaking(false) })) setSpeaking(true)
  }
  return (
    <button type="button" className="speak-btn" onClick={toggle} aria-label={speaking ? 'Stop reading' : label} aria-pressed={speaking}>
      {speaking ? <StopIcon /> : <SpeakerIcon />}
      <span>{speaking ? 'Stop' : label}</span>
    </button>
  )
}
