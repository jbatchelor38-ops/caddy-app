import { registerSW } from 'virtual:pwa-register'

type Listener = (ready: boolean) => void
let updateReady = false
let listeners: Listener[] = []
let apply: ((reload?: boolean) => Promise<void>) | undefined

/** Registers the service worker. A new version waits until the user taps Update. */
export function startUpdates() {
  apply = registerSW({
    onNeedRefresh() {
      updateReady = true
      listeners.forEach((l) => l(true))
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
