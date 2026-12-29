import { describe, expect, it } from 'vitest'
import { STAR_HILL_MAP } from '../data/starHillMap'
import { atTee } from '../domain/tee'
import type { Club, LngLat, Round } from '../domain/types'
import { yardsBetween } from '../geo/geo'
import { ballSpot } from '../state/ball'
import { defaults, sanitize } from '../state/data'
import { atMyBall, justLogged, pendingShot, realAim, shotStart } from '../state/game'

const round: Round = { id: 'r', courseId: 'c', courseName: 'C', nineOrder: [0], tee: 'White', startedAt: 0, scores: [], current: 0 }
const driver: Club = { id: 'd', name: 'Driver', carry: 240, enabled: true }
const seven: Club = { id: '7', name: '7 Iron', carry: 150, enabled: true }
const tee: LngLat = [-77.06, 34.7]
const LNG = 111_320 * Math.cos((34.7 * Math.PI) / 180)
/** Yards toward the green (north) and to the right of the tee. */
const at = (along: number, right = 0): LngLat => [tee[0] + (right * 0.9144) / LNG, tee[1] + (along * 0.9144) / 111_320]
const hole = { tee, green: { middle: at(400) } }
const T = 1_000_000

describe('a tee shot with the phone in the cart', () => {
  const cart = at(-5, 40)
  const d0 = defaults()
  const start = shotStart(d0, round, 1, cart, hole, atTee(hole, cart), 8)
  const teed = atMyBall(d0, round, { hole: 1, here: start.from, phone: start.phone, error: start.error, club: driver, startNew: true }, yardsBetween, T)

  it('starts at the tee box, not the cart', () => {
    expect(teed.data.shots[0]).toMatchObject({ from: tee, phone: cart })
    expect(teed.data.shots[0].fromError).toBeUndefined()
  })

  it('measures the drive from the tee box', () => {
    const ball = at(230)
    const next = shotStart(teed.data, round, 1, ball, hole, atTee(hole, ball), 4)
    expect(next).toEqual({ from: ball, error: 4 })
    const b = atMyBall(teed.data, round, { hole: 1, here: next.from, club: seven, startNew: true }, yardsBetween, T + 60_000)
    const drive = b.data.shots[0]
    expect(Math.round(yardsBetween(drive.from, drive.to!))).toBe(230)
    expect(b.data.shots[1]).not.toHaveProperty('phone')
  })

  it('does not count a second tap in the cart as a short shot', () => {
    const again = atMyBall(teed.data, round, { hole: 1, here: cart, club: driver, startNew: true }, yardsBetween, T + 5000)
    expect(again.data).toBe(teed.data)
    expect(justLogged(teed.data, round, 1, cart, yardsBetween, T + 5000)?.id).toBe(teed.started)
  })

  it('keeps the lie with the shot while the phone is still in the cart', () => {
    const now = Date.now()
    const live = atMyBall(d0, round, { hole: 1, here: tee, phone: cart, club: driver, lie: 'tee', startNew: true }, yardsBetween, now)
    expect(ballSpot(live.data, round, 0, cart, undefined, true)).toMatchObject({ lie: 'tee', shot: { id: live.started } })
  })

  it('survives saving and loading', () => {
    expect(sanitize({ shots: teed.data.shots }).data.shots[0].phone).toEqual(cart)
    expect(pendingShot(sanitize({ shots: teed.data.shots }).data, round, 1, T + 1)?.from).toEqual(tee)
  })
})

describe('knowing you are on the tee', () => {
  it('covers a cart path beside or behind it, but not a ball topped off the front', () => {
    expect(atTee(hole, at(0, 50))).toBe(true)
    expect(atTee(hole, at(-45, 20))).toBe(true)
    expect(atTee(hole, at(45))).toBe(false)
    expect(atTee(hole, at(0, 70))).toBe(false)
    expect(atTee({ green: hole.green }, at(0))).toBe(false)
  })

  it('leaves the start alone when the tee is not mapped, or a shot is already tracked', () => {
    expect(shotStart(defaults(), round, 1, at(3), { green: hole.green }, false, 5)).toEqual({ from: at(3), error: 5 })
  })

  it('uses the phone when you say you are on a tee that is not the mapped one', () => {
    expect(shotStart(defaults(), round, 1, at(90), hole, true, 5)).toEqual({ from: at(90), error: 5 })
  })

  it('never takes one Star Hill green for its own tee', () => {
    for (const n of STAR_HILL_MAP) for (const h of n.holes) if (h.green.middle) expect(atTee(h, h.green.middle)).toBe(false)
  })
})

it('measures the aim from the tee box, and scales what it played like', () => {
  const green = at(150)
  const a = realAim({ from: tee, phone: at(-30), club: seven, middle: green, playsLike: 198 }, yardsBetween)
  expect(Math.round(a.aimYards!)).toBe(150)
  expect(a.playsLike).toBe(165)
  expect(realAim({ from: tee, phone: tee, club: driver, middle: at(400), playsLike: 400 }, yardsBetween)).toEqual({})
})
