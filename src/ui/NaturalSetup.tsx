import { cancelNatural, downloadNatural, NATURAL_MB, useNatural } from '../platform/natural/pack'

/** The one-time download of the voice that sounds like a person. */
export function NaturalSetup() {
  const { state, progress } = useNatural()
  if (state === 'unsupported' || state === 'checking' || state === 'ready') return null
  const pct = Math.round(progress * 100)
  return (
    <section className="card voice-setup" aria-label="Natural voice">
      <h3 className="card-title">{state === 'downloading' ? 'Getting the Natural Voice' : 'Give Your Caddy a Natural Voice'}</h3>
      {state === 'downloading' ? (
        <>
          <div className="progress" role="progressbar" aria-label="Downloading natural voice" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
          <p className="secondary small">{pct}% of {NATURAL_MB} MB. Keep Caddy open until it&rsquo;s done.</p>
          <button className="btn-tinted" onClick={cancelNatural}>Cancel</button>
        </>
      ) : (
        <>
          <p className="body">
            {state === 'full' ? `This phone doesn\u2019t have room for it. Free up about ${NATURAL_MB * 2} MB and try again.`
              : state === 'failed' ? 'The download didn\u2019t finish. Check your connection and try again. It picks up where it left off.'
                : `Sounds like a person, not a robot. It\u2019s a one-time ${NATURAL_MB} MB download, so use Wi-Fi. After that it works without signal.`}
          </p>
          <button className="btn-filled" onClick={() => void downloadNatural()}>{state === 'none' ? `Download (${NATURAL_MB} MB)` : 'Try Again'}</button>
        </>
      )}
    </section>
  )
}
