import { createStore, del, get, set } from 'idb-keyval'

/**
 * Key-value storage adapter. The web build stores everything on the device in
 * IndexedDB. A Capacitor build can swap in @capacitor/preferences or SQLite.
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>
  set<T>(key: string, value: T): Promise<void>
  remove(key: string): Promise<void>
}

class IndexedDbStore implements KeyValueStore {
  private store = createStore('caddy-app', 'kv')
  get<T>(key: string) {
    return get<T>(key, this.store)
  }
  set<T>(key: string, value: T) {
    return set(key, value, this.store)
  }
  remove(key: string) {
    return del(key, this.store)
  }
}

class MemoryStore implements KeyValueStore {
  private map = new Map<string, unknown>()
  async get<T>(key: string) {
    return this.map.get(key) as T | undefined
  }
  async set<T>(key: string, value: T) {
    this.map.set(key, value)
  }
  async remove(key: string) {
    this.map.delete(key)
  }
}

export function createStorage(): KeyValueStore {
  return typeof indexedDB === 'undefined' ? new MemoryStore() : new IndexedDbStore()
}

/** Ask the browser not to evict our data (iOS can clear site data otherwise). */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}
