import { useSyncExternalStore } from 'react'

function mediaHook(rule: string): () => boolean {
  const query = typeof window !== 'undefined' ? window.matchMedia?.(rule) : undefined
  const subscribe = (cb: () => void) => {
    query?.addEventListener('change', cb)
    return () => query?.removeEventListener('change', cb)
  }
  return () => useSyncExternalStore(subscribe, () => query?.matches ?? false, () => false)
}

/** The unfolded screen turned wide: the same rule as `.two-col` in index.css. */
export const useWide = mediaHook('(orientation: landscape) and (min-width: 800px)')

/** Wide and tall enough to split the Hole screen: map on the left, the hole on the right. A phone on its side is too short. */
export const useSplit = mediaHook('(orientation: landscape) and (min-width: 800px) and (min-height: 540px)')
