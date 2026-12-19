/** Keeps the screen on during a round, where the device supports it. */
export interface ScreenAwake {
  /** Starts keeping the screen on. The listener hears whether it's working. */
  enable(onChange?: (on: boolean) => void): void
  disable(): void
}

class WebScreenAwake implements ScreenAwake {
  private sentinel: WakeLockSentinel | null = null
  private wanted = false
  private onChange?: (on: boolean) => void
  private onVisible = () => {
    if (this.wanted && document.visibilityState === 'visible') void this.acquire()
  }

  enable(onChange?: (on: boolean) => void) {
    this.wanted = true
    this.onChange = onChange
    document.addEventListener('visibilitychange', this.onVisible)
    void this.acquire()
  }

  disable() {
    this.wanted = false
    this.onChange = undefined
    document.removeEventListener('visibilitychange', this.onVisible)
    void this.sentinel?.release().catch(() => {})
    this.sentinel = null
  }

  private async acquire() {
    if (!('wakeLock' in navigator)) {
      this.onChange?.(false)
      return
    }
    if (this.sentinel && !this.sentinel.released) return
    try {
      const s = await navigator.wakeLock.request('screen')
      // disable() may have run while we waited: let go straight away.
      if (!this.wanted) {
        void s.release().catch(() => {})
        return
      }
      this.sentinel = s
      this.onChange?.(true)
      s.addEventListener('release', () => {
        if (this.sentinel === s) this.sentinel = null
        if (!this.wanted) return
        this.onChange?.(false)
        // iOS drops the lock on its own at times; ask again while visible.
        if (document.visibilityState === 'visible') setTimeout(() => void this.acquire(), 1000)
      })
    } catch {
      this.onChange?.(false)
    }
  }
}

export function createScreenAwake(): ScreenAwake {
  return new WebScreenAwake()
}
