import { expect, test } from 'vitest'
import { deleteLiveShot, pendingShot } from '../state/game'
import type { AppData } from '../state/data'
import type { LngLat, Round, Shot } from '../domain/types'

const MIN = 60_000
const now = 100 * MIN
const at = (y: number): LngLat => [-77, 34 + y / 100_000]
const shot = (id: string, ago: number, from: number, to?: number): Shot => ({
  id, source: 'app', at: now - ago * MIN, roundId: 'r', hole: 1, clubName: 'Driver', from: at(from), ...(to === undefined ? {} : { to: at(to) }),
})
const round = { id: 'r' } as Round
const data = (...shots: Shot[]) => ({ shots }) as unknown as AppData

test('deleting the shot you are walking to leaves the one before it waiting', () => {
  const d = deleteLiveShot(data(shot('a', 5, 0, 200), shot('b', 1, 200)), round, 'b', now)
  expect(d.shots.map((s) => s.id)).toEqual(['a'])
  expect(d.shots[0].to).toBeUndefined()
  expect(pendingShot(d, round, 1, now)?.id).toBe('a')
})

test('an old shot before it keeps where it finished', () => {
  const d = deleteLiveShot(data(shot('a', 25, 0, 200), shot('b', 1, 200)), round, 'b', now)
  expect(d.shots[0].to).toEqual(at(200))
})

test('deleting an earlier shot leaves the others alone', () => {
  const c = shot('c', 1, 350)
  const a = shot('a', 9, 0, 200)
  expect(deleteLiveShot(data(a, shot('b', 5, 200, 350), c), round, 'b', now).shots).toEqual([a, c])
})
