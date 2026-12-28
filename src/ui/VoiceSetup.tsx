import { cancelPack, downloadPack, PACK_MB, usePack } from '../platform/voice/pack'

/** The one-time speech download, offered when you first reach for the microphone. */
export function VoiceSetup({ onLater, onKeyboard }: { onLater?: () => void; onKeyboard?: () => void }) {
  const { state, progress } = usePack()
  if (state === 'unsupported' || state === 'checking') return null
  const pct = Math.round(progress * 100)
  return (
    <section className="card voice-setup" aria-label="Set up voice">
      <h3 className="card-title">{state === 'ready' ? 'Voice Is Ready' : state === 'downloading' ? 'Setting Up Voice' : 'Set Up Voice'}</h3>
      {state === 'ready' ? <p className="body">Tap the microphone and talk. It works without signal, as often as you like.</p>
        : state === 'downloading' ? (
          <>
            <div className="progress" role="progressbar" aria-label="Downloading voice" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
            <p className="secondary small">{pct}% of {PACK_MB} MB. Keep Caddy open until it&rsquo;s done.</p>
            <button className="btn-tinted" onClick={cancelPack}>Cancel</button>
          </>
        ) : (
          <>
            <p className="body">
              {state === 'failed' ? 'The download didn\u2019t finish. Check your connection and try again.'
                : `A one-time ${PACK_MB} MB download lets this phone turn your voice into words by itself: no waiting between tries, no signal needed, and your voice never leaves the phone.`}
            </p>
            <div className="btn-row">
              <button className="btn-filled" onClick={() => void downloadPack()}>{state === 'failed' ? 'Try Again' : `Download (${PACK_MB} MB)`}</button>
              {onLater && <button className="btn-tinted" onClick={onLater}>Not Now</button>}
            </div>
            {onKeyboard && <button className="text-btn" onClick={onKeyboard}>Use the Keyboard Instead</button>}
          </>
        )}
    </section>
  )
}
