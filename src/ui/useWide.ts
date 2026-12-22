import { useSyncExternalStore } from 'react'

/** The unfolded screen turned wide: the same rule as `.two-col` in index.css. */
const query = typeof window !== 'undefined' ? window.matchMedia?.('(orientation: landscape) and (min-width: 800px)') : undefined
const subscribe = (cb: () => void) => {
  query?.addEventListener('change', cb)
  return () => query?.removeEventListener('change', cb)
}

export function useWide(): boolean {
  return useSyncExternalStore(subscribe, () => query?.matches ?? false, () => false)
}
