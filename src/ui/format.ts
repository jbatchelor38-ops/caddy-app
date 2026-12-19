import type { Units } from '../domain/types'
export const unitShort = (u: Units) => (u === 'yards' ? 'yd' : 'm')
