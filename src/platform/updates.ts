import { registerSW } from 'virtual:pwa-register'

type Listener = (ready: boolean) => void
let updateReady = false
let listeners: Listener[] = []
let apply: ((reload?: boolean) => Promise<void>) | undefined
/** Don't ask the server more often than this. */
const CHECK_EVERY_MS = 30 * 60 * 1000

/**
 * Registers the service worker. A new version waits until the user taps
 * Update, which keeps everything saved on the phone. The app also looks for
 * a new version each time it's brought back on screen, so a Home Screen app
 * left open for days still finds updates, and there's never a reason to
 * delete it and add it again (which would erase its saved data on iPhone).
 */
export function startUpdates() {
  let lastCheck = Date.now()
  apply = registerSW({
    onNeedRefresh() {
      updateReady = true
      listeners.forEach((l) => l(true))
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - lastCheck < CHECK_EVERY_MS || !navigator.onLine) return
        lastCheck = Date.now()
        reg.update().catch(() => undefined)
      })
    },
  })
}

export function onUpdateReady(l: Listener): () => void {
  listeners.push(l)
  l(updateReady)
  return () => {
    listeners = listeners.filter((x) => x !== l)
  }
}

export function applyUpdate() {
  void apply?.(true)
}
