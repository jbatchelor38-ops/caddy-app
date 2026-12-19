import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { hazardsInPlay, layupClub, planShot, readHazard, rollYards, troubleLong } from '../domain/strategy'
import type { Hazard, LngLat } from '../domain/types'
import { bearingBetween, offset, yardsBetween } from '../geo/geo'
import { defaults, sanitize } from '../state/data'
import { hasUserData, userDataSignature } from '../state/backup'

/** A made-up spot and a hole running due north from it. */
const TEE: LngLat = [-100, 40]
const yd = (n: number) => n * 0.9144
/** A spot `along` yards up the hole and `across` yards right (+) or left (−) of it. */
const at = (along: number, across = 0): LngLat => offset(offset(TEE, yd(along), 0), yd(Math.abs(across)), across >= 0 ? 90 : -90)
const GREEN = at(380)
const bag = defaultBag()
const club = (name: string) => bag.find((c) => c.name === name)!
const hz = (kind: Hazard['kind'], a: LngLat, b?: LngLat): Hazard => ({ id: `${kind}-${a[1]}`, kind, a, ...(b ? { b } : {}) })

describe('reading hazards', () => {
  it('knows the side, and where it starts and ends', () => {
    const r = readHazard(hz('water', at(150, 20), at(170, 25)), TEE, GREEN)
    expect(r.side).toBe('right')
    expect(Math.round(r.reach)).toBeGreaterThanOrEqual(151)
    expect(Math.round(r.clear)).toBeLessThanOrEqual(172)
    expect(Math.round(r.nearAlong)).toBe(150)
  })
  it('calls a hazard across the line when it crosses it', () => {
    expect(readHazard(hz('water', at(200, -15), at(205, 15)), TEE, GREEN).side).toBe('across')
    expect(readHazard(hz('bunker', at(240, 4)), TEE, GREEN).side).toBe('across')
  })
  it('measures a creek across the fairway at your line, with its depth', () => {
    // Tapped at its left and right ends, straight across.
    const r = readHazard(hz('water', at(200, -30), at(200, 30)), TEE, GREEN)
    expect(Math.round(r.reach)).toBe(194)
    expect(Math.round(r.clear)).toBe(206)
    // A diagonal creek: where it crosses your line, not its far tip.
    const d = readHazard(hz('water', at(150, -40), at(250, 40)), TEE, GREEN)
    expect(Math.round(d.clear)).toBe(206)
    // Tapped at its near and far banks on your line.
    const b = readHazard(hz('water', at(180, 2), at(195, -2)), TEE, GREEN)
    expect([Math.round(b.reach), Math.round(b.clear)]).toEqual([180, 195])
  })
  it('only counts it as across when it crosses ahead of you', () => {
    const r = readHazard(hz('water', at(-40, -10), at(120, 50)), at(10), GREEN, 395)
    expect(r.side).toBe('right')
  })
  it('leaves out trouble behind you or far off the line', () => {
    const list = [hz('water', at(-40, 10)), hz('trees', at(200, -80)), hz('bunker', at(230, -20))]
    expect(hazardsInPlay(list, TEE, GREEN).map((r) => r.hazard.kind)).toEqual(['bunker'])
    expect(hazardsInPlay(undefined, TEE, GREEN)).toEqual([])
  })
  it('keeps water that starts beside you and runs on ahead', () => {
    const fromTee = hazardsInPlay([hz('water', at(5, -25), at(370, -25))], TEE, GREEN)
    expect(fromTee).toHaveLength(1)
    expect(fromTee[0].side).toBe('left')
    expect(fromTee[0].alongside).toBe(true)
    // Trees you've walked past are gone; the part still ahead stays.
    expect(hazardsInPlay([hz('trees', at(150, -30), at(260, -30))], at(225), GREEN)).toHaveLength(1)
    expect(hazardsInPlay([hz('trees', at(150, -30), at(230, -30))], at(225), GREEN)).toEqual([])
  })
})

describe('approach plans', () => {
  const from = at(230)
  const green = GREEN

  it('aims away from your miss and from water by the green, but stays on the green', () => {
    const hazards = hazardsInPlay([hz('water', at(370, 18), at(395, 18))], from, green)
    const p = planShot({ from, green, club: club('7 Iron'), approach: true, hazards, clubMiss: 8 })
    // 5 for the miss plus 7 for the water, capped at 8.
    expect(p.shift).toBe(-8)
    expect(p.reasons).toEqual(['your 7 Iron misses right', 'water right of the green'])
    expect(bearingBetween(from, p.at)).toBeLessThan(bearingBetween(from, green))
    expect(yardsBetween(p.at, green)).toBeCloseTo(8, 0)
  })
  it('moves less for a bunker than for water', () => {
    const hazards = hazardsInPlay([hz('bunker', at(375, 16))], from, green)
    expect(planShot({ from, green, club: club('7 Iron'), approach: true, hazards }).shift).toBe(-4)
  })
  it('adds the crosswind on top', () => {
    const p = planShot({ from, green, club: club('7 Iron'), approach: true, hazards: [], windAim: 7 })
    expect(p.shift).toBe(7)
    expect(p.reasons).toEqual(['the crosswind'])
  })
  it('never lets the wind aim you at water: aims at the middle and lets it blow away', () => {
    const hazards = hazardsInPlay([hz('water', at(370, 18), at(395, 18))], from, green)
    const p = planShot({ from, green, club: club('7 Iron'), approach: true, hazards, windAim: 11 })
    expect(p.shift).toBe(0)
    expect(p.reasons).toEqual(['water right of the green', 'the wind moves it away from the water'])
  })
  it('stays in the middle with the same trouble on both sides, and leans toward the lighter one', () => {
    const both = hazardsInPlay([hz('bunker', at(375, -15)), hz('bunker', at(378, 16))], from, green)
    const p = planShot({ from, green, club: club('7 Iron'), approach: true, hazards: both })
    expect(p.shift).toBe(0)
    expect(p.reasons).toEqual(['trouble on both sides of the green'])
    const mixed = hazardsInPlay([hz('water', at(370, -18), at(395, -18)), hz('bunker', at(378, 16))], from, green)
    const q = planShot({ from, green, club: club('7 Iron'), approach: true, hazards: mixed })
    expect(q.shift).toBe(3)
    expect(q.reasons).toEqual(['water left, only bunker right'])
  })
  it('warns when the club won\u2019t clear water in front, and lays up to a full wedge', () => {
    const hazards = hazardsInPlay([hz('water', at(365, -20), at(365, 20))], at(220), green)
    const p = planShot({ from: at(220), green, club: club('7 Iron'), approach: true, hazards, bag })
    expect(p.warning).toBe('Water in front takes 151 yd to clear and your 7 Iron carries about 155 yd. Take your 6 Iron, or lay up short of it with your GW.')
    expect(p.safer?.name).toBe('GW')
    // Farther out, lay up to leave about a full wedge (GW, 105).
    expect(layupClub(bag, club('Hybrid'), 200, 300)?.name).toBe('5 Iron')
    expect(layupClub(bag, club('Hybrid'), 200, 250)?.name).toBe('9 Iron')
  })
  it('checks every hazard in front, not just the nearest', () => {
    const hazards = hazardsInPlay([hz('bunker', at(270, 2)), hz('water', at(355, -20), at(368, 20))], from, green)
    const p = planShot({ from, green, club: club('8 Iron'), approach: true, hazards, bag })
    expect(p.warning).toMatch(/^Water in front/)
  })
  it('never says lay up for a bunker', () => {
    const hazards = hazardsInPlay([hz('bunker', at(360, -10), at(372, 10))], from, green)
    const p = planShot({ from, green, club: club('9 Iron'), approach: true, hazards, bag })
    expect(p.warning).toMatch(/^Bunker in front .* Take your 8 Iron, or play to the open side\.$/)
    expect(p.safer).toBeUndefined()
  })
  it('says so when there\u2019s water long', () => {
    const hazards = hazardsInPlay([hz('water', at(392, -30), at(392, 30))], from, green)
    expect(troubleLong(hazards, 150)?.hazard.kind).toBe('water')
    expect(planShot({ from, green, club: club('7 Iron'), approach: true, hazards }).reasons).toEqual(['water long'])
  })
})

describe('tee plans', () => {
  it('lands the drive away from fairway bunkers and your usual miss', () => {
    const hazards = hazardsInPlay([hz('bunker', at(220, 18), at(245, 20))], TEE, GREEN)
    const p = planShot({ from: TEE, green: GREEN, club: club('Driver'), approach: false, hazards, teeMiss: 'right', bag })
    expect(p.kind).toBe('tee')
    expect(p.yards).toBe(230)
    expect(p.leaves).toBe(150)
    // 8 for the bunker, 8 for the miss, capped at 12.
    expect(p.shift).toBe(-12)
    expect(p.reasons).toEqual(['bunker right where it lands', 'you miss right off the tee'])
    expect(p.exact).toBe(true)
  })
  it('counts roll: a 3 Wood that carries short of a creek can still roll in', () => {
    const hazards = hazardsInPlay([hz('water', at(222, -30), at(222, 30))], TEE, GREEN)
    const p = planShot({ from: TEE, green: GREEN, club: club('3 Wood'), approach: false, hazards, bag })
    expect(p.warning).toBe('Water crosses from 216 yd to 228 yd. Your 3 Wood flies about 210 yd and can roll into it. Your Hybrid stays short of it.')
    // Hybrid 190 + 12 roll = 202, short of 216 − 10.
    expect(p.safer?.name).toBe('Hybrid')
  })
  it('doesn\u2019t count the wind twice: a drive into the wind that still clears is fine', () => {
    // Into the wind the Driver really carries 207; the creek ends at 196.
    const hazards = hazardsInPlay([hz('water', at(190, -30), at(190, 30))], TEE, GREEN)
    const p = planShot({ from: TEE, green: GREEN, club: club('Driver'), carries: 207, approach: false, hazards, bag })
    expect(p.warning).toBeUndefined()
    expect(p.yards).toBe(207)
  })
  it('only offers a shorter club as the safe one', () => {
    const hazards = hazardsInPlay([hz('water', at(173, -30), at(190, 30))], at(10), GREEN)
    const p = planShot({ from: at(10), green: GREEN, club: club('7 Iron'), approach: false, hazards, bag })
    expect(p.safer!.carry).toBeLessThan(155)
  })
  it('without a fairway target on a par 4 or 5, gives a side, not a spot', () => {
    const hazards = hazardsInPlay([hz('bunker', at(220, 18), at(245, 20))], TEE, GREEN)
    const p = planShot({ from: TEE, green: GREEN, club: club('Driver'), approach: false, hazards, maybeDogleg: true })
    expect(p.exact).toBe(false)
    expect(p.shift).toBe(-8)
  })
  it('aims down your fairway target on a dogleg', () => {
    const fw = at(230, 60)
    const fairway = { at: fw, hazards: hazardsInPlay([hz('water', at(200, 80), at(280, 80))], TEE, fw, 290) }
    const p = planShot({ from: TEE, green: GREEN, club: club('Driver'), approach: false, hazards: [], fairway, maybeDogleg: false })
    expect(p.toFairway).toBe(true)
    expect(p.exact).toBe(true)
    // Landing toward the corner, nudged away from the water on its right.
    expect(bearingBetween(TEE, p.at)).toBeGreaterThan(5)
    expect(bearingBetween(TEE, p.at)).toBeLessThan(bearingBetween(TEE, fw))
    expect(p.reasons).toEqual(['water right where it lands'])
  })
  it('never plans a landing spot past the green', () => {
    const p = planShot({ from: at(300), green: GREEN, club: club('3 Wood'), approach: false, hazards: [] })
    expect(p.yards).toBeLessThanOrEqual(70)
  })
  it('picks lay-up clubs by roll', () => {
    expect(rollYards(club('Driver'))).toBe(20)
    expect(rollYards(club('5 Iron'))).toBe(12)
    expect(rollYards(club('8 Iron'))).toBe(6)
    expect(layupClub(bag, club('Driver'), 200)?.name).toBe('5 Iron')
  })
})

describe('saving hazards', () => {
  it('keeps good hazards and drops broken ones', () => {
    const d = defaults()
    const hole = d.courses[0].nines[0].holes[0]
    const withHazards = { ...hole, hazards: [hz('water', at(100), at(120)), { id: 'x', kind: 'lava', a: at(1) }, { id: 'y', kind: 'ob', a: [500, 0] }] }
    const course = { ...d.courses[0], nines: [{ ...d.courses[0].nines[0], holes: [withHazards, ...d.courses[0].nines[0].holes.slice(1)] }, ...d.courses[0].nines.slice(1)] }
    const again = sanitize(JSON.parse(JSON.stringify({ ...d, courses: [course] }))).data
    expect(again.courses[0].nines[0].holes[0].hazards?.map((z) => z.kind)).toEqual(['water'])
    // A hole from before hazards existed stays as it was.
    expect('hazards' in again.courses[0].nines[0].holes[1]).toBe(false)
  })
  it('drops repeated hazard ids and keeps a fairway target', () => {
    const d = defaults()
    const hole = { ...d.courses[0].nines[0].holes[0], fairway: at(230), hazards: [hz('water', at(100)), hz('water', at(100))] }
    const course = { ...d.courses[0], nines: [{ ...d.courses[0].nines[0], holes: [hole] }] }
    const again = sanitize(JSON.parse(JSON.stringify({ ...d, courses: [course] }))).data.courses[0].nines[0].holes[0]
    expect(again.hazards).toHaveLength(1)
    expect(again.fairway).toEqual(at(230))
  })
  it('asks for a backup once you map a hazard', () => {
    const d = defaults()
    const before = userDataSignature(d)
    const hole = { ...d.courses[0].nines[0].holes[0], hazards: [hz('bunker', at(100))] }
    const withOne = { ...d, courses: [{ ...d.courses[0], nines: [{ ...d.courses[0].nines[0], holes: [hole, ...d.courses[0].nines[0].holes.slice(1)] }, ...d.courses[0].nines.slice(1)] }, ...d.courses.slice(1)] }
    expect(userDataSignature(withOne)).not.toBe(before)
    expect(hasUserData(withOne)).toBe(true)
  })
})
