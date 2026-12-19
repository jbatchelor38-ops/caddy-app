import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { hazardsInPlay, planShot, readHazard } from '../domain/strategy'
import type { Hazard, LngLat } from '../domain/types'
import { bearingBetween, offset, yardsBetween } from '../geo/geo'
import { defaults, sanitize } from '../state/data'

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
  it('knows the side, and how far to reach and clear it', () => {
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
  it('leaves out trouble behind you or far off the line', () => {
    const list = [hz('water', at(-40, 10)), hz('trees', at(200, -80)), hz('bunker', at(230, -20))]
    expect(hazardsInPlay(list, TEE, GREEN).map((r) => r.hazard.kind)).toEqual(['bunker'])
    // Trees you're already level with aren't on this shot.
    expect(hazardsInPlay([hz('trees', at(150, -30), at(260, -30))], at(225), GREEN)).toEqual([])
    expect(hazardsInPlay(undefined, TEE, GREEN)).toEqual([])
  })
})

describe('approach plans', () => {
  const from = at(230)
  const green = GREEN

  it('aims away from your miss and from trouble by the green, but stays on the green', () => {
    const hazards = hazardsInPlay([hz('water', at(370, 18), at(395, 18))], from, green)
    const p = planShot({ from, green, club: club('7 Iron'), approach: true, hazards, clubMiss: 8 })
    // 5 for the miss plus 4 for the water, capped at 6.
    expect(p.shift).toBe(-6)
    expect(p.reasons).toEqual(['your 7 Iron misses right', 'water right of the green'])
    expect(bearingBetween(from, p.at)).toBeLessThan(bearingBetween(from, green))
    expect(yardsBetween(p.at, green)).toBeCloseTo(6, 0)
  })
  it('adds the crosswind on top', () => {
    const p = planShot({ from, green, club: club('7 Iron'), approach: true, hazards: [], windAim: 7 })
    expect(p.shift).toBe(7)
    expect(p.reasons).toEqual(['the crosswind'])
  })
  it('stays in the middle with trouble on both sides', () => {
    const hazards = hazardsInPlay([hz('bunker', at(375, -15)), hz('bunker', at(378, 16))], from, green)
    const p = planShot({ from, green, club: club('7 Iron'), approach: true, hazards })
    expect(p.shift).toBe(0)
    expect(p.reasons).toEqual(['trouble on both sides of the green'])
  })
  it('warns when the club won\u2019t clear water in front, and offers a lay-up club', () => {
    const hazards = hazardsInPlay([hz('water', at(370, -20), at(388, 20))], at(230), green)
    const p = planShot({ from, green, club: club('7 Iron'), approach: true, hazards, bag })
    expect(p.warning).toMatch(/^Water in front takes 1\d\d yd to clear and your 7 Iron carries about 155 yd/)
    expect(p.safer?.name).toBe('PW')
  })
})

describe('tee plans', () => {
  it('lands the drive away from fairway bunkers and your usual miss', () => {
    const hazards = hazardsInPlay([hz('bunker', at(220, 18), at(245, 20))], TEE, GREEN)
    const p = planShot({ from: TEE, green: GREEN, club: club('Driver'), approach: false, hazards, teeMiss: 'right', bag })
    expect(p.kind).toBe('tee')
    expect(p.yards).toBe(230)
    // 8 for the bunker, 8 for the miss, capped at 12.
    expect(p.shift).toBe(-12)
    expect(p.reasons).toEqual(['bunker right where it lands', 'you miss right off the tee'])
  })
  it('spots a creek across the landing area and finds a club that stays short', () => {
    const hazards = hazardsInPlay([hz('water', at(222, -30), at(232, 30))], TEE, GREEN)
    const p = planShot({ from: TEE, green: GREEN, club: club('Driver'), approach: false, hazards, bag })
    expect(p.warning).toMatch(/^Water crosses from 2\d\d yd to 2\d\d yd, right where your Driver lands/)
    expect(p.safer?.name).toBe('3 Wood')
  })
  it('never plans a landing spot past the green', () => {
    const p = planShot({ from: at(300), green: GREEN, club: club('3 Wood'), approach: false, hazards: [] })
    expect(p.yards).toBeLessThanOrEqual(70)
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
})
