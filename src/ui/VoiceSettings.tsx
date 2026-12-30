import { useState } from 'react'
import { naturalChoice, readVoicePrefs, saveVoicePrefs, speak, stopSpeaking, synth, useVoices, type SpeechSpeed, type VoicePrefs } from '../platform/speech'
import { isNaturalId, NATURAL_VOICES } from '../domain/naturalVoices'
import { chooseVoice, voiceLabel } from '../domain/voices'
import { NATURAL_MB, removeNatural, useNatural } from '../platform/natural/pack'
import { voiceLines, voiceReport } from '../platform/voice/log'
import { PACK_MB, removePack, usePack } from '../platform/voice/pack'
import { NaturalSetup } from './NaturalSetup'
import { VoiceSetup } from './VoiceSetup'

const SAMPLE = '7 Iron. Plays like 152 yd, into a light breeze. Aim at the middle of the green, the miss is short.'

/** Settings: which of the phone's voices reads the caddy, how fast, and a sample to hear it. */
export function VoiceSettings() {
  const voices = useVoices()
  const natural = useNatural()
  const [prefs, setPrefs] = useState<VoicePrefs>(readVoicePrefs)
  if (!synth()) return null
  const ready = natural.state === 'ready'
  const chosen = naturalChoice(prefs) ?? chooseVoice(voices, prefs.voiceURI)?.voiceURI ?? ''
  const change = (p: Partial<VoicePrefs>, sample = true) => {
    const next = { ...prefs, ...p }
    setPrefs(next)
    saveVoicePrefs(next)
    if (sample) speak(SAMPLE, { prefs: next })
  }
  return (
    <>
      <span className="group-label">Caddy voice</span>
      {!ready && <NaturalSetup />}
      <div className="group">
        <label className="row-item">
          <span>Voice</span>
          <select
            value={chosen}
            onChange={(e) => change({ ...(isNaturalId(e.target.value) ? { natural: e.target.value } : { natural: 'off' as const, voiceURI: e.target.value || undefined }), tooMuch: undefined })}
            disabled={voices.length === 0 && !ready}
          >
            {ready && (
              <optgroup label="Natural">
                {NATURAL_VOICES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </optgroup>
            )}
            <optgroup label="From Your iPhone">
              {voices.length === 0 && <option value="">iPhone default</option>}
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>{voiceLabel(v)}</option>
              ))}
            </optgroup>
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
          <span className="stack"><span>Say the shot at my ball</span><span className="secondary small">Tap At My Ball to hear the distance, the club and where to aim. Only the distance in Tournament Mode.</span></span>
          <span className="switch">
            <input type="checkbox" checked={!prefs.quietAtBall} onChange={(e) => change({ quietAtBall: e.target.checked ? undefined : true }, false)} />
          </span>
        </label>
        <label className="row-item">
          <span className="stack"><span>Keep the conversation going</span><span className="secondary small">Answers out loud, then listens for your next question.</span></span>
          <span className="switch">
            <input type="checkbox" checked={!prefs.oneAtATime} onChange={(e) => change({ oneAtATime: e.target.checked ? undefined : true }, false)} />
          </span>
        </label>
        {/* A conversation is always out loud, so there's nothing to choose. */}
        {prefs.oneAtATime && <label className="row-item">
          <span>Answer aloud when I talk</span>
          <span className="switch">
            <input type="checkbox" checked={Boolean(prefs.answers)} onChange={(e) => change({ answers: e.target.checked || undefined }, false)} />
          </span>
        </label>}
        <div className="row-item">
          <span>Hear a sample</span>
          <span style={{ display: 'flex', gap: 20 }}>
            <button type="button" className="text-btn strong" onClick={() => speak(SAMPLE, { prefs })}>Listen</button>
            <button type="button" className="text-btn" onClick={stopSpeaking}>Stop</button>
          </span>
        </div>
        {ready && (
          <div className="row-item">
            <span className="stack"><span>Natural voice is ready</span><span className="secondary small">{NATURAL_MB} MB on this phone. Works without signal.</span></span>
            <button type="button" className="text-btn" onClick={() => { stopSpeaking(); void removeNatural() }}>Remove</button>
          </div>
        )}
      </div>
      <p className="footnote">
        {ready ? <>
          {prefs.tooMuch && <>Caddy closed while the natural voice was on, so your iPhone&rsquo;s own voice took over. Pick a natural voice above to try it again.{' '}</>}
          The natural voices are made by a computer, right on this phone. If one can&rsquo;t keep up, your iPhone&rsquo;s own voice finishes for it.{' '}
          <a href={`${import.meta.env.BASE_URL}voice/natural/LICENSE.txt`} target="_blank" rel="noreferrer">Voice license</a>
        </> : 'iPhones only share their older voices with web apps, so the ones in the list can sound robotic.'}
      </p>
    </>
  )
}

/** Settings: the speech download, and what the microphone has been doing. */
export function TalkSettings() {
  const { state } = usePack()
  const [report, setReport] = useState<string>()
  const [copied, setCopied] = useState(false)
  if (state === 'checking') return null
  return (
    <>
      <span className="group-label">Talking to Your Caddy</span>
      {state !== 'ready' && state !== 'unsupported' && <VoiceSetup />}
      <div className="group">
        {state === 'ready' && (
          <div className="row-item">
            <span className="stack"><span>Voice is ready</span><span className="secondary small">{PACK_MB} MB on this phone. Works without signal.</span></span>
            <button type="button" className="text-btn" onClick={() => void removePack()}>Remove</button>
          </div>
        )}
        <div className="row-item">
          <span className="stack"><span>Microphone report</span><span className="secondary small">{voiceLines().length ? 'What the microphone did and when, never what you said.' : 'Nothing yet.'}</span></span>
          <button type="button" className="text-btn" aria-expanded={report !== undefined} onClick={() => { setCopied(false); setReport(report === undefined ? voiceReport() : undefined) }}>{report === undefined ? 'Show' : 'Hide'}</button>
        </div>
        {report !== undefined && (
          <>
            <pre className="voice-report" tabIndex={0}>{report}</pre>
            <div className="row-item">
              <span role="status">{copied ? 'Copied' : 'To send when something goes wrong'}</span>
              <button type="button" className="text-btn strong" onClick={() => void navigator.clipboard?.writeText(report).then(() => setCopied(true), () => undefined)}>Copy</button>
            </div>
          </>
        )}
      </div>
    </>
  )
}
