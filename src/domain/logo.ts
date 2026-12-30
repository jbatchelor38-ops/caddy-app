import { LOGO_CADDY } from '../data/logoArt'
import type { Scheme } from './scheme'

/**
 * The logo in a scheme's colors, as an image address that works with no
 * signal. The icon on the Home Screen is the iPhone's own copy, and stays green and gold.
 */
export function logoUrl({ deep, badge: [top, bottom] }: Scheme): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="100" height="100" fill="${deep}"/><path d="M58.50 0.00 H100.00 V100.00 H36.00 L58.50 63.00 Z" fill="url(#g)"/><path transform="${LOGO_CADDY.transform}" d="${LOGO_CADDY.path}" fill="#fff" fill-rule="evenodd"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
