import { describe, expect, it } from 'vitest'
import { clampPin, readGreen } from '../domain/green'
import { atNextTee, scoreHint } from '../domain/quickScore'
import type { Hole, LngLat, Shot } from '../domain/types'
import { offset, yardsBetween, METERS_PER_YARD } from '../geo/geo'
import { sanitize } from '../state/data'

const tee: LngLat = [-77, 34.6]
const at = (y: number, x = 0): LngLat => offset(offset(tee, y * METERS_PER_YARD, 0), Math.abs(x) * METERS_PER_YARD, x < 0 ? -90 : 90)
const green = { front: at(385), middle: at(400), back: at(415) }
const hole: Hole = { number: 1, par: 4, tee, green, fairway: at(230) }

describe('green view', () => {
  it('measures the pin from the front edge and the middle', () => {
    const g = readGreen(at(250), green, [], at(408, 5))!
    expect(g.depth).toBeCloseTo(30, 0)
    expect(g.pinOn).toBeCloseTo(23, 0)
    expect(g.past).toBeCloseTo(8, 0)
    expect(g.across).toBeCloseTo(5, 0)
  })
  it('starts at the middle, with the middle as the safe spot when nothing is mapped', () => {
    const g = readGreen(tee, green, undefined)!
    expect(g.pin).toEqual(green.middle)
    expect(g.safe).toEqual(green.middle)
    expect(g.advice).toBe('Play for the middle.')
  })
  it('leans away from trouble and warns off a pin beside it', () => {
    const water = { id: 'w', kind: 'water' as const, a: at(380, 22), b: at(420, 22) }
    const g = readGreen(tee, green, [water], at(400, 8))!
    expect(g.trouble).toEqual([{ side: 'right', kind: 'water' }])
    expect(g.safe[0]).toBeLessThan(green.middle[0])
    expect(g.advice).toMatch(/touch left: water right\..*trouble side/)
    expect(readGreen(tee, green, [water], at(400, -8))!.advice).not.toMatch(/chase/)
  })
  it('sees a creek that only passes the green in its middle, and ignores trouble far off', () => {
    const creek = { id: 'c', kind: 'water' as const, a: at(375, -80), b: at(375, 80) }
    expect(readGreen(tee, green, [creek])!.trouble).toEqual([{ side: 'short', kind: 'water' }])
    expect(readGreen(tee, green, [{ id: 'x', kind: 'bunker', a: at(230, 20) }])!.trouble).toEqual([])
  })
  it('cannot be read with one edge mapped, and holds when you stand on the middle', () => {
    expect(readGreen(tee, { front: at(385) }, [])).toBeUndefined()
    expect(readGreen(at(400), green, [])!.advice).toBe('Play for the middle.')
  })
  it('keeps the pin by the green', () => {
    expect(clampPin(green, at(405))).toEqual(at(405))
    expect(yardsBetween(clampPin(green, at(300))!, at(400))).toBeCloseTo(23, 0)
  })
})

const shot = (i: number, from: LngLat, to?: LngLat, x: Partial<Shot> = {}): Shot => ({ id: `s${i}`, source: 'app', at: i, clubName: '7 Iron', from, to, ...x })

describe('score from tracked shots', () => {
  const two = [shot(1, at(2), at(230)), shot(2, at(230), at(402), { lie: 'fairway' })]
  it('adds putts and penalties to a full chain, and waits for putts', () => {
    expect(scoreHint(hole, {}, two)).toEqual({ shots: 2, fairway: 'hit' })
    expect(scoreHint(hole, { putts: 2, penalties: 1 }, two)?.strokes).toBe(5)
  })
  it('says nothing when a shot is missing, unfinished, unsure or short of the green', () => {
    expect(scoreHint(hole, { putts: 2 }, [two[1]])).toBeUndefined()
    expect(scoreHint(hole, { putts: 2 }, [two[0], shot(2, at(290), at(402))])).toBeUndefined()
    expect(scoreHint(hole, { putts: 2 }, [two[0], shot(2, at(230))])).toBeUndefined()
    expect(scoreHint(hole, { putts: 2 }, [two[0], shot(2, at(230), at(402), { toError: 40 })])).toBeUndefined()
    expect(scoreHint(hole, { putts: 2 }, [two[0], shot(2, at(230), at(370))])).toBeUndefined()
  })
  it('only calls the tee shot from the lie you picked', () => {
    const rough = (x: number, lie?: Shot['lie']) => scoreHint(hole, {}, [shot(1, at(0), at(230, x)), shot(2, at(230, x), at(400), { lie })])?.fairway
    expect(rough(25, 'deepRough')).toBe('right')
    expect(rough(-25, 'lightRough')).toBe('left')
    expect(rough(25)).toBeUndefined()
    expect(rough(3, 'lightRough')).toBeUndefined()
  })
})

describe('next hole suggestion', () => {
  const next: Hole = { number: 2, par: 4, tee: at(450, 30), green: {} }
  it('only on the next tee', () => {
    expect(atNextTee(at(448, 30), hole, next)).toBe(true)
    expect(atNextTee(at(400), hole, next)).toBe(false)
    expect(atNextTee(at(448, 30), hole, undefined)).toBe(false)
  })
  it('stays quiet when this hole\u2019s tee is right there too', () => {
    expect(atNextTee(at(3), hole, { ...next, tee: at(10, 5) })).toBe(false)
  })
})

describe('saved data', () => {
  const round = { id: 'r', courseId: 'c', courseName: 'Millport', nineOrder: [0], tee: 'White', startedAt: 1, scores: Array(9).fill({}), current: 0 }
  it('keeps good pins, drops bad ones, and turns the zoom on for older data', () => {
    const d = sanitize({ settings: {}, rounds: [{ ...round, finishedAt: 2, pins: { 0: at(400), 3: 'x', evil: at(1) } }] }).data
    expect(d.rounds[0].pins).toEqual({ 0: at(400) })
    expect(d.settings.zoomGreen).toBe(true)
  })
})
