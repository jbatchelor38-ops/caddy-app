import type { Hole } from '../domain/types'

/**
 * Star Hill's holes as mapped on the course, built into the app so a fresh
 * install (a new phone, or the Home Screen icon deleted and added again)
 * starts with every hole already mapped. It only fills a Star Hill course
 * that has nothing mapped at all, so your own maps always win.
 *
 * Made from a backup file with: node scripts/bake-star-hill-map.mjs <backup.json>
 */
export type BakedHole = Pick<Hole, 'number' | 'tee' | 'fairway' | 'green' | 'hazards'>

export const STAR_HILL_MAP: { name: string; holes: BakedHole[] }[] = []
