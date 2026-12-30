import { describe, expect, it } from 'vitest'
import type { Club, Hole, LngLat, Round } from '../domain/types'
import { METERS_PER_YARD, offset, yardsBetween } from '../geo/geo'
import { defaults, sanitize } from '../state/data'
import type { AppData } from '../state/data'
import { addTeeShot, atMyBall, missedTeeShot, pendingShot } from '../state/game'
import { scoreHint } from '../domain/quickScore'

const tee: LngLat = [-77.06, 34.7]
const at = (y: number): LngLat => offset(tee, y * METERS_PER_YARD, 0)
const hole: Hole = { number: 1, par: 4, tee, green: { front: at(345), middle: at(355), back: at(365) } }
const round: Round = { id: 'r', courseId: 'c', courseName: 'C', nineOrder: [0], tee: 'White', startedAt: 0, scores: [], current: 0 }
const driver: Club = { id: 'd', name: 'Driver', carry: 230, enabled: true }
const three: Club = { id: '3', name: '3 Wood', carry: 210, enabled: true }
const seven: Club = { id: '7', name: '7 Iron', carry: 150, enabled: true }
const T = 1_000_000
const base = (): AppData => ({ ...defaults(), bag: [seven, driver, three], shots: [] })
const press = (d: AppData, y: number, club: Club, t = T, r = round) => atMyBall(d, r, { hole: 1, here: at(y), club, startNew: true, error: 4 }, yardsBetween, t).data

describe('a tee shot you forgot to track', () => {
  it('is offered from the ball you did tap at, with the driver on a par 4', () => {
    const m = missedTeeShot(press(base(), 205, seven), round, 1, hole)!
    expect(Math.round(m.yards)).toBe(205)
    expect(m.club.name).toBe('Driver')
  })
  it('remembers what you hit from this tee before', () => {
    const last = press(base(), 0, three, 5, { ...round, id: 'old' })
    expect(missedTeeShot(press(last, 205, seven), round, 1, hole)!.club.name).toBe('3 Wood')
  })
  it('goes in before the shot you tracked, leaves that one waiting, and completes the hole', () => {
    const d = press(base(), 205, seven)
    const res = addTeeShot(d, round, 1, hole, driver)
    expect(pendingShot(res.data, round, 1, T + 1000)?.clubName).toBe('7 Iron')
    const add = res.data.shots.find((s) => s.id === res.id)!
    expect(add).toMatchObject({ from: tee, lie: 'tee', clubId: 'd', toError: 4 })
    const done = atMyBall(res.data, round, { hole: 1, here: at(355), startNew: false, error: 4 }, yardsBetween, T + 60_000).data
    expect(scoreHint(hole, {}, done.shots)?.shots).toBe(2)
    expect(sanitize(res.data).data.shots).toHaveLength(2)
    expect(missedTeeShot(res.data, round, 1, hole)).toBeUndefined()
  })
  it('stays quiet when the tee shot was tracked, or one swing could not have got there', () => {
    expect(missedTeeShot(press(base(), 0, driver), round, 1, hole)).toBeUndefined()
    expect(missedTeeShot(press(press(base(), 0, driver), 205, seven, T + 9000), round, 1, hole)).toBeUndefined()
    expect(missedTeeShot(press(base(), 310, seven), round, 1, hole)).toBeUndefined()
    expect(missedTeeShot(base(), round, 1, hole)).toBeUndefined()
  })
})
