/** Keeps the screen on during a round, where the device supports it. */
export interface ScreenAwake {
  enable(): Promise<boolean>
  disable(): Promise<void>
}

class WebScreenAwake implements ScreenAwake {
  private sentinel: WakeLockSentinel | null = null
  private wanted = false
  private onVisible = () => {
    if (this.wanted && document.visibilityState === 'visible') void this.acquire()
  }

  async enable() {
    this.wanted = true
    document.addEventListener('visibilitychange', this.onVisible)
    return this.acquire()
  }

  async disable() {
    this.wanted = false
    document.removeEventListener('visibilitychange', this.onVisible)
    await this.sentinel?.release().catch(() => {})
    this.sentinel = null
  }

  private async acquire() {
    if (!('wakeLock' in navigator)) return false
    try {
      this.sentinel = await navigator.wakeLock.request('screen')
      return true
    } catch {
      return false
    }
  }
}

export function createScreenAwake(): ScreenAwake {
  return new WebScreenAwake()
}
