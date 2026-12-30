import { describe, expect, it } from 'vitest'
import { chipClub, putterOf, suggestClub, withPutter } from '../domain/bag'
import { canPutt, offGreen, onGreen } from '../domain/green'
import { clubStats } from '../domain/learning'
import { shotResult } from '../domain/replay'
import { shotsOnHole } from '../domain/strokesGained'
import type { Club, Hole, LngLat, Round, Shot } from '../domain/types'
import { offset, yardsBetween } from '../geo/geo'
import { defaults, sanitize } from '../state/data'
import { atMyBall, setShotClub } from '../state/game'
import { caddyAdvice } from '../state/round'
import type { holeView } from '../state/round'
import { playWords } from '../ui/liveHole'

// Made-up data only: a 36 yard deep green in the middle of nowhere.
const tee: LngLat = [-100, 40]
const at = (y: number): LngLat => offset(tee, y * 0.9144, 0)
const green = { front: at(382), middle: at(400), back: at(418) }
const hole: Hole = { number: 1, par: 4, tee, green }
const view = { hole, idx: 0, holes: [hole], nineIdx: 0, nine: { name: 'A', holes: [hole] } } as unknown as ReturnType<typeof holeView>
const club = (name: string, carry: number): Club => ({ id: name, name, carry, enabled: true })
const bag = [club('7 Iron', 150), club('PW', 110), club('60 Degree', 60)]
const d = { ...defaults(), bag }
const advise = (y: number, cond: Parameters<typeof caddyAdvice>[5] = {}, target?: LngLat) => caddyAdvice(d, view, at(y), 'good', target, cond).advice

describe('the fringe', () => {
  it('starts where the mapped green ends', () => {
    expect(offGreen(green, at(377))).toBeCloseTo(3, 0)
    expect(onGreen(green, at(381))).toBe(true)
    expect(onGreen(green, at(377))).toBe(false)
    expect(offGreen({ front: at(382) }, at(377))).toBeUndefined()
  })
  it('allows the putter on short grass only', () => {
    expect(canPutt(green, at(377), undefined)).toBe(true)
    expect(canPutt(green, at(377), 'fairway')).toBe(true)
    for (const lie of ['lightRough', 'deepRough', 'greensideBunker', 'recovery'] as const) expect(canPutt(green, at(377), lie)).toBe(false)
    expect(canPutt(green, at(350), undefined)).toBe(false)
  })
})

describe('the caddy by the green', () => {
  it('says putter or chip on the fringe of a deep green, not a pitch', () => {
    // 23 yards from the middle, 3 off the edge.
    expect(advise(377)).toEqual({ label: 'Putter or chip', kind: 'putt' })
    expect(advise(366)).toMatchObject({ kind: 'pitch', club: { name: '60 Degree' } })
  })
  it('still chips from the rough and splashes out of sand', () => {
    expect(advise(377, { lie: 'lightRough' })?.kind).toBe('pitch')
    expect(advise(377, { lie: 'greensideBunker' })?.kind).toBe('pitch')
  })
  it('goes by a target you tapped away from the green', () => {
    expect(advise(377, {}, at(300))?.kind).not.toBe('putt')
  })
  it('never takes a putter in the bag for the shortest wedge', () => {
    const withOne = [...bag, club('Putter', 20)]
    expect(suggestClub(withOne, 30)?.club?.name).toBe('60 Degree')
    expect(chipClub(withOne)?.name).toBe('60 Degree')
  })
  it('puts your own pick into words', () => {
    const putt = { label: 'Putter or chip', kind: 'putt' as const }
    expect(playWords(putt, undefined, 'Putter')).toBe('putt it')
    expect(playWords(putt, undefined, '60 Degree')).toBe('chip it with your 60 Degree')
  })
})

describe('a putt from the fringe', () => {
  const round: Round = { id: 'r', courseId: 'c', courseName: 'C', nineOrder: [0], tee: 'White', startedAt: 0, scores: [], current: 0 }
  const press = atMyBall(d, round, { hole: 1, here: at(377), club: chipClub(bag), startNew: true, part: true }, yardsBetween, 1_000_000)
  const putted = setShotClub(press.data, press.started!, putterOf(bag), false)

  it('is one change away, with or without a putter in the bag', () => {
    expect(press.data.shots[0].clubName).toBe('60 Degree')
    expect(putted.shots[0]).toMatchObject({ clubName: 'Putter', clubId: 'putter' })
    expect(withPutter(bag).map((c) => c.name)).toEqual(['7 Iron', 'PW', '60 Degree', 'Putter'])
    const own = [...bag, club('My Putter', 0)]
    expect(withPutter(own)).toBe(own)
    expect(putterOf(own).id).toBe('My Putter')
  })
  it('survives a save, and never touches a club distance', () => {
    expect(sanitize(JSON.parse(JSON.stringify(putted))).data.shots[0].clubName).toBe('Putter')
    const done = putted.shots.map((s) => ({ ...s, to: at(399) }))
    expect(clubStats(done, bag)).toEqual([])
    expect(shotResult({ n: 1, shot: done[0], yards: 22, gapBefore: false, notes: [] }, String)).toBeUndefined()
  })
  it('counts as a short-game shot, but a putt on the green does not', () => {
    const s = (i: number, clubName: string, from: LngLat, to: LngLat): Shot => ({ id: `s${i}`, source: 'app', at: i, clubName, from, to })
    const shots = [s(1, 'Driver', tee, at(230)), s(2, '7 Iron', at(230), at(377)), s(3, 'Putter', at(377), at(399))]
    expect(shotsOnHole(hole, shots, green.middle, yardsBetween).shortGameShots).toBe(1)
    expect(shotsOnHole(hole, [...shots, s(4, 'Putter', at(399), at(400))], green.middle, yardsBetween).shortGameShots).toBe(1)
  })
})
