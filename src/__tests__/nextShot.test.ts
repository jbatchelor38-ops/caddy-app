import { describe, expect, it } from 'vitest'
import { onGreen } from '../domain/green'
import type { Club, Course, LngLat, Round } from '../domain/types'
import { yardsBetween } from '../geo/geo'
import type { AppData } from '../state/data'
import { defaults } from '../state/data'
import { aimPending, atMyBall, targetIsOld } from '../state/game'
import { saveSpokenNote, undoSpokenNote } from '../state/spokenNote'

const round: Round = { id: 'r', courseId: 'c', courseName: 'C', nineOrder: [0], tee: 'White', startedAt: 0, scores: [], current: 0 }
const driver: Club = { id: 'd', name: 'Driver', carry: 240, enabled: true }
const seven: Club = { id: '7', name: '7 Iron', carry: 150, enabled: true }
const wedge: Club = { id: 's', name: 'Sand Wedge', carry: 80, enabled: true }
const tee: LngLat = [-77.06, 34.7]
const LNG = 111_320 * Math.cos((34.7 * Math.PI) / 180)
const at = (along: number, right = 0): LngLat => [tee[0] + (right * 0.9144) / LNG, tee[1] + (along * 0.9144) / 111_320]
const middle = at(400)
const hole = { tee, green: { middle, front: at(385), back: at(415) } }
const T = 1_000_000
const start: AppData = { ...defaults(), bag: [driver, seven, wedge], rounds: [round], activeRoundId: 'r' }
const press = (d: AppData, here: LngLat, club: Club, now: number, more = {}) => atMyBall(d, round, { hole: 1, here, club, startNew: true, ...more }, yardsBetween, now).data
const driven = press(start, tee, driver, T)

describe('a target goes once its shot is hit', () => {
  const old = (set: { at: number; from?: LngLat }, here: LngLat, d = driven) => targetIsOld(d, round, 1, hole, set, here, yardsBetween)
  it('lets go of one tapped before the last shot, or while standing there', () => {
    expect(old({ at: T - 5000, from: tee }, at(230))).toBe(true)
    expect(old({ at: T + 5000, from: at(3) }, at(230))).toBe(true)
  })
  it('keeps one tapped at the new ball, or on the way to it', () => {
    expect(old({ at: T + 90_000, from: at(230) }, at(230))).toBe(false)
    expect(old({ at: T + 60_000, from: at(150) }, at(230))).toBe(false)
  })
  it('keeps it while you are still at the same ball', () => {
    expect(old({ at: T - 5000, from: tee }, at(1))).toBe(false)
  })
  it('lets go of a tee target even when the drive was not tracked', () => {
    expect(old({ at: T, from: tee }, at(230), start)).toBe(true)
    expect(old({ at: T, from: tee }, at(2), start)).toBe(false)
  })
  it('puts a target tapped after At My Ball on that shot, and takes it off again', () => {
    const now = Date.now()
    const d = press(start, at(230), seven, now)
    const spot = at(370, 20)
    expect(aimPending(d, round, 1, at(230), spot, middle, yardsBetween).shots[0].aim).toEqual(spot)
    expect(aimPending(aimPending(d, round, 1, at(230), spot, middle, yardsBetween), round, 1, at(230), undefined, middle, yardsBetween).shots[0].aim).not.toEqual(spot)
    expect(aimPending(d, round, 1, at(300), spot, middle, yardsBetween)).toBe(d)
  })
})

describe('around the green', () => {
  it('is only on the green on the green', () => {
    expect(onGreen(hole.green, at(360))).toBe(false)
    expect(onGreen(hole.green, at(380))).toBe(false)
    expect(onGreen(hole.green, at(395))).toBe(true)
    expect(onGreen({}, at(395))).toBe(false)
  })
  it('tracks a chip without letting it set the club distance', () => {
    const d = press(press(start, at(300), seven, T), at(372), wedge, T + 60_000, { part: true })
    expect(d.shots).toHaveLength(2)
    expect(d.shots[1]).toMatchObject({ clubName: 'Sand Wedge', excluded: true, partial: true })
    const done = atMyBall(d, round, { hole: 1, here: at(398), club: wedge, startNew: false }, yardsBetween, T + 120_000).data
    expect(done.shots).toHaveLength(2)
    expect(done.shots[1].to).toBeDefined()
    expect(done.shots[1].partial).toBe(true)
  })
})

describe('a spoken note saves itself', () => {
  const spot = { round, course: undefined, hole: 1, par: 4, onTee: false }
  it('goes with the shot it is about, and comes back off cleanly', () => {
    const d = press(driven, at(230), seven, T + 60_000)
    const { data, saved } = saveSpokenNote(d, 'I chunked that driver', spot, 'n1', T + 62_000)
    expect(data.log[0]).toMatchObject({ id: 'n1', club: 'Driver', shotId: d.shots[0].id })
    expect(data.shots[0].excluded).toBe(true)
    expect(saved.parts[0].also).toContain('mishit')
    const back = undoSpokenNote(data, saved)
    expect(back.log).toEqual([])
    expect(back.shots).toEqual(d.shots)
    expect(undoSpokenNote(back, saved)).toBe(back)
  })
  it('stands alone when you name a different club than the last shot', () => {
    const { data } = saveSpokenNote(driven, 'My seven iron was way off', spot, 'n1', T + 60_000)
    expect(data.log[0].club).toBe('7 Iron')
    expect(data.log[0].shotId).toBeUndefined()
  })
  it('puts a chip back as a part swing when its note is taken back', () => {
    const d = press(press(driven, at(372), wedge, T + 60_000, { part: true }), at(398), wedge, T + 120_000)
    const chip = d.shots[1]
    const { data, saved } = saveSpokenNote(d, 'I chunked that chip', spot, 'n1', T + 122_000)
    expect(data.shots[1].partial).toBeUndefined()
    expect(undoSpokenNote(data, saved).shots[1]).toMatchObject({ id: chip.id, excluded: true, partial: true })
  })

  const two = press(driven, at(230), seven, T + 60_000)
  const uses = (d: AppData) => d.shots.map((s) => (!s.excluded ? 'clean' : s.partial ? 'part' : 'mishit'))
  const kept = (text: string, d = two, now = T + 120_000) => saveSpokenNote(d, text, spot, 'n1', now)
  it.each([
    ['sliced my drive into the trees then chunked my second shot', 'clean', 'mishit'],
    ['I topped my tee shot but my second was great', 'mishit', 'clean'],
    ['chunked my drive', 'mishit', 'clean'],
    ['good drive and then I chunked it', 'clean', 'mishit'],
    ['chunked both of them', 'mishit', 'mishit'],
    ['my third shot was chunked', 'clean', 'clean'],
  ])('%s', (text, a, b) => {
    const { data, saved } = kept(text)
    expect(uses(data)).toEqual([a, b])
    expect(undoSpokenNote(data, saved).shots).toEqual(two.shots)
    expect(undoSpokenNote(data, saved).log).toEqual([])
  })
  it('knows a shot you only just walked up to is not hit yet', () => {
    expect(uses(kept('I chunked that one', two, T + 65_000).data)).toEqual(['mishit', 'clean'])
  })
  it('counts from the tee even when the drive was not tracked', () => {
    const nine = { number: 1, par: 4, tee, green: hole.green }
    const course = { id: 'c', name: 'C', nines: [{ name: 'N', holes: [nine] }] } as unknown as Course
    const d = press(start, at(230), seven, T)
    const { data } = saveSpokenNote(d, 'topped my drive and then hit a great second shot', { ...spot, course }, 'n1', T + 60_000)
    expect(uses(data)).toEqual(['clean'])
    expect(data.log.map((e) => [e.kind, e.shotId ?? null])).toEqual([['tee', null], ['approach', d.shots[0].id]])
  })
  it('leaves the shot alone when you name a club it was not', () => {
    expect(uses(kept('chunked my second shot with the sand wedge').data)).toEqual(['clean', 'clean'])
  })
})
