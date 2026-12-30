import { describe, expect, test } from 'vitest'
import { holePicture, placeNumbers } from '../domain/holePicture'
import { replayRound } from '../domain/replay'
import type { Hole, LngLat, Shot } from '../domain/types'

/** Yards north of the tee. */
const at = (y: number): LngLat => [-77, 34 + (y * 0.9144) / 111_195]
const shot = (id: string, from: number, to?: number): Shot => ({ id, source: 'app', at: from + 1000, hole: 1, clubName: 'Driver', from: at(from), ...(to === undefined ? {} : { to: at(to) }) })
const mapped = { number: 1, par: 4, tee: at(0), green: { middle: at(400) } } as unknown as Hole
const bare = { number: 1, par: 4, green: {} } as unknown as Hole
const draw = (hole: Hole, ...shots: Shot[]) => holePicture(replayRound({ holes: [hole], scores: [{}], shots, log: [] })[0])

describe('the hole picture', () => {
  test('puts shots where they started and stopped between the tee and the flag', () => {
    const p = draw(mapped, shot('a', 0, 100), shot('b', 100, 300))
    expect(p.tee).toBe(0)
    expect(p.flag).toBe(1)
    expect(p.shots[0].to).toBeCloseTo(0.25, 2)
    expect(p.shots[1].from).toBeCloseTo(0.25, 2)
    expect(p.shots[1].to).toBeCloseTo(0.75, 2)
  })
  test('a shot over the green lands past the flag, and the next starts there', () => {
    const p = draw(mapped, shot('a', 300, 440), { ...shot('b', 440, 402), at: 5000 })
    expect(p.flag).toBeCloseTo(400 / 440, 2)
    expect(p.shots[0].to).toBeCloseTo(1, 2)
    expect(p.shots[1].from).toBeCloseTo(1, 2)
  })
  test('shows an untracked drive as a gap from the tee', () => {
    expect(draw(mapped, shot('a', 270, 395)).shots[0].gapFrom).toBe(0)
    expect(draw(mapped, shot('a', 0, 200)).shots[0].gapFrom).toBeUndefined()
  })
  test('a shot with no finish has only a start', () => {
    expect(draw(mapped, shot('a', 0)).shots[0].to).toBeUndefined()
  })
  test('a hole with no mapped green lays shots end to end, with no flag', () => {
    const p = draw(bare, shot('a', 0, 100), shot('b', 100, 400))
    expect(p.flag).toBeUndefined()
    expect(p.shots.map((s) => s.to)).toEqual([expect.closeTo(0.25, 2), 1])
  })
  test('eight numbers at the same spot never cover each other', () => {
    const put = placeNumbers(Array.from({ length: 8 }, () => ({ x: 380, y: 90 })), { width: 434, top: 14, bottom: 92 })
    for (const [i, a] of put.entries()) for (const b of put.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(26)
  })
})
