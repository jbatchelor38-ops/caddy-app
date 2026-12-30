import { useState } from 'react'
import { removeOwnPhoto, saveOwnPhoto, useOwnPhoto } from '../platform/ownPhoto'

/** Settings: a photo of yours behind the tabs, in place of the course photos. */
export function PhotoSetting() {
  const own = useOwnPhoto()
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<string>()
  const run = (job: () => Promise<void>) => {
    setBusy(true)
    setTrouble(undefined)
    void job()
      .catch((e: Error) => setTrouble(e.message))
      .finally(() => setBusy(false))
  }
  return (
    <>
      <div className="row-item photo-row">
        <span className="stack">
          <span>Background photo</span>
          <span className={trouble ? 'small photo-trouble' : 'secondary small'} role="status">
            {busy ? 'Getting it ready\u2026' : trouble ?? (own ? 'Your photo, on this phone only' : 'The app\u2019s course photos')}
          </span>
        </span>
        {own && <img className="photo-thumb" src={own} alt="Your background" />}
        <label className={busy ? 'text-btn strong photo-pick busy' : 'text-btn strong photo-pick'}>
          {own ? 'Change' : 'Choose'}
          <input
            type="file"
            accept="image/*"
            className="visually-hidden"
            aria-label={own ? 'Change your background photo' : 'Choose a background photo'}
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              // Cleared so picking the same photo again still counts.
              e.target.value = ''
              if (file) run(() => saveOwnPhoto(file))
            }}
          />
        </label>
      </div>
      {own && (
        <button type="button" className="row-item link" disabled={busy} onClick={() => run(removeOwnPhoto)}>
          <span>Use the Course Photos Again</span>
        </button>
      )}
    </>
  )
}
