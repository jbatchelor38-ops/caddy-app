import { describe, expect, it } from 'vitest'
import { readSpoken } from '../domain/caddyLog'
import type { Club, LngLat, Round } from '../domain/types'
import { yardsBetween } from '../geo/geo'
import { defaults, sanitize } from '../state/data'
import { atMyBall, pendingShot, setShotClub, shotForNote, undoBallPress } from '../state/game'

const round: Round = { id: 'r', courseId: 'c', courseName: 'C', nineOrder: [0, 1], tee: 'White', startedAt: 0, scores: [], current: 0 }
const driver: Club = { id: 'd', name: 'Driver', carry: 240, enabled: true }
const seven: Club = { id: '7', name: '7 Iron', carry: 150, enabled: true }
const tee: LngLat = [-77.06, 34.7]
// About 1 yard per 0.0000099 degrees of latitude.
const north = (p: LngLat, yards: number): LngLat => [p[0], p[1] + (yards * 0.9144) / 111_320]
const T = 1_000_000

describe('At My Ball', () => {
  it('starts the tee shot, then finishes it and starts the next at the ball', () => {
    const d0 = defaults()
    const a = atMyBall(d0, round, { hole: 1, here: tee, club: driver, startNew: true }, yardsBetween, T)
    expect(a.started).toBeDefined()
    expect(a.finished).toBeUndefined()
    const ball = north(tee, 230)
    const b = atMyBall(a.data, round, { hole: 1, here: ball, club: seven, startNew: true }, yardsBetween, T + 120_000)
    expect(b.finished).toBe(a.started)
    const drive = b.data.shots.find((s) => s.id === a.started)!
    expect(Math.round(yardsBetween(drive.from, drive.to!))).toBe(230)
    expect(pendingShot(b.data, round, 1, T + 130_000)?.clubName).toBe('7 Iron')
  })

  it('does nothing when tapped again from the same spot', () => {
    const a = atMyBall(defaults(), round, { hole: 1, here: tee, club: driver, startNew: true }, yardsBetween, T)
    const again = atMyBall(a.data, round, { hole: 1, here: north(tee, 2), club: driver, startNew: true }, yardsBetween, T + 5000)
    expect(again.started).toBeUndefined()
    expect(again.data).toBe(a.data)
  })

  it('only finishes the last shot near the green', () => {
    const a = atMyBall(defaults(), round, { hole: 1, here: tee, club: seven, startNew: true }, yardsBetween, T)
    const b = atMyBall(a.data, round, { hole: 1, here: north(tee, 145), club: seven, startNew: false }, yardsBetween, T + 60_000)
    expect(b.finished).toBe(a.started)
    expect(b.started).toBeUndefined()
    expect(b.data.shots).toHaveLength(1)
  })

  it('undo takes back the new shot and leaves the last one waiting', () => {
    const a = atMyBall(defaults(), round, { hole: 1, here: tee, club: driver, startNew: true }, yardsBetween, T)
    const b = atMyBall(a.data, round, { hole: 1, here: north(tee, 230), club: seven, startNew: true }, yardsBetween, T + 60_000)
    const back = undoBallPress(b.data, b)
    expect(back.shots).toHaveLength(1)
    expect(back.shots[0].to).toBeUndefined()
    const nearGreen = atMyBall(a.data, round, { hole: 1, here: north(tee, 230), startNew: false }, yardsBetween, T + 60_000)
    expect(undoBallPress(nearGreen.data, nearGreen).shots[0].to).toBeUndefined()
  })

  it('changing the club drops an aim that no longer fits', () => {
    const green = north(tee, 150)
    const a = atMyBall(defaults(), round, { hole: 1, here: tee, club: seven, aim: green, aimYards: 150, startNew: true }, yardsBetween, T)
    const id = a.started!
    expect(setShotClub(a.data, id, driver, false).shots[0].aim).toBeUndefined()
    expect(setShotClub(a.data, id, driver, true).shots[0].aim).toEqual(green)
    expect(setShotClub(a.data, id, { ...seven, id: '8', name: '8 Iron', carry: 140 }, false).shots[0].aim).toEqual(green)
  })

  it('a note is about the shot just hit, or the one that just finished', () => {
    const a = atMyBall(defaults(), round, { hole: 1, here: tee, club: driver, startNew: true }, yardsBetween, T)
    expect(shotForNote(a.data, round, 1, T + 30_000)?.id).toBe(a.started)
    const b = atMyBall(a.data, round, { hole: 1, here: north(tee, 230), club: seven, startNew: true }, yardsBetween, T + 60_000)
    // Just tapped At My Ball: the note is about the drive.
    expect(shotForNote(b.data, round, 1, T + 65_000)?.id).toBe(a.started)
  })
})

describe('Voice notes', () => {
  it('reads tags and distance from what you say', () => {
    expect(readSpoken('Pulled it left into the bunker, went 140 yards')).toEqual({ tags: ['left', 'bunker'], yards: 140 })
    expect(readSpoken('chunked it, came up short')).toEqual({ tags: ['fat', 'short'] })
    expect(readSpoken('Great drive, pured it')).toEqual({ tags: ['good'] })
  })
  it("doesn't count what you say didn't happen", () => {
    expect(readSpoken("didn't top it, just a little right").tags).toEqual(['right'])
    expect(readSpoken('not left, it was long').tags).toEqual(['long'])
    expect(readSpoken('good contact but thin').tags).toEqual(['thin'])
    expect(readSpoken('had 100 yards left').tags).toEqual([])
  })
  it('keeps a spoken note with no words, and loads it back', () => {
    const d = defaults()
    d.log = [{ id: 'l1', roundId: 'r', hole: 1, at: 1, kind: 'tee', tags: [], voice: true }]
    expect(sanitize(JSON.parse(JSON.stringify(d))).data.log).toHaveLength(1)
  })
})
