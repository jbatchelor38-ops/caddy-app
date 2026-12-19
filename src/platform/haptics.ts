/**
 * A tiny buzz on a tap, where the phone allows it. Android browsers do;
 * iPhone Safari ignores it, and the press animation in CSS covers that.
 */
export function tap(ms = 8): void {
  try {
    navigator.vibrate?.(ms)
  } catch {
    // Not allowed here. The visual press still shows.
  }
}
