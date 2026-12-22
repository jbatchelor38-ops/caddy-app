import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { favoriteDistance } from '../domain/favorite'
import { goalAdvice, goalChoices, goalLine, goalName, goalProgress } from '../domain/goal'
import { landingArea, landingRing } from '../domain/landing'
import { clubStats, statsForClub } from '../domain/learning'
import { shotOptions, shotRisk } from '../domain/options'
import type { Look } from '../domain/options'
import { realWorld } from '../domain/profile'
import { hazardsInPlay, planShot } from '../domain/strategy'
import type { Club, Hazard, Hole, LngLat, Shot } from '../domain/types'
import { offset, yardsBetween } from '../geo/geo'
import { sanitize, DEFAULT_SETTINGS } from '../state/data'

const O: LngLat = [-77, 34.6]
const at = (y: number, right = 0): LngLat => offset(offset(O, y * 0.9144, 0), Math.abs(right) * 0.9144, right < 0 ? -90 : 90)
const bag = defaultBag()
const club = (n: string) => bag.find((c) => c.name === n)!
const fmt = (y: number) => `${Math.round(y)} yd`
let id = 0
const shot = (c: Club, y: number, right = 0, x: Partial<Shot> = {}): Shot => ({ id: `s${id++}`, source: 'app', at: id * 1e7, clubName: c.name, clubId: c.id, from: O, to: at(y, right), aim: at(c.carry), aimYards: c.carry, ...x })
const water = (from: number, to: number): Hazard => ({ id: 'w', kind: 'water', a: at(from), b: at(to) })

/** The same wiring as useCaddy, with no weather. */
function ways(o: { toGreen: number; pick: string; approach: boolean; hazards?: Hazard[]; shots?: Shot[]; onTee?: boolean; par3Tee?: boolean; prefer?: number; preferSet?: boolean; doubt?: string; exact?: boolean }) {
  const green = at(o.toGreen)
  const stats = clubStats(o.shots ?? [], bag)
  const reads = hazardsInPlay(o.hazards, O, green)
  const look = (c: Club, approach: boolean): Look => ({
    club: c, approach, reads, carries: c.carry,
    odds: realWorld(o.shots ?? [], c, statsForClub(stats, c)),
    plan: planShot({ from: O, green, club: c, approach, hazards: reads, bag, prefer: o.prefer, doubt: o.doubt, maybeDogleg: o.exact === false, fmt }),
    area: landingArea({ club: c, stats: statsForClub(stats, c) }),
  })
  return shotOptions({ pick: club(o.pick), approach: o.approach, toGreen: o.toGreen, bag, look, onTee: o.onTee, par3Tee: o.par3Tee, prefer: o.prefer, preferSet: o.preferSet, doubt: o.doubt, fmt })
}
const brief = (r: ReturnType<typeof ways>) => r.map((o) => `${o.kind}:${o.club.name}:${o.risk.level}`)
const shakyHybrid = Array.from({ length: 14 }, (_, i) => shot(club('Hybrid'), i % 7 < 4 ? 90 : 190, 0, i % 7 < 4 ? { excluded: true } : {}))

describe('landing area', () => {
  it('is a labeled guess with few shots, sized from the club', () => {
    const a = landingArea({ club: club('7 Iron'), stats: undefined })
    expect(a.source).toBe('guess')
    expect(a.along).toBe(161) // 155 carry and 6 of roll
    expect(a.width).toBeCloseTo(161 * 0.12)
    expect(a.inside).toBeUndefined()
  })
  it('uses your own pattern once there are enough aimed shots, and counts what fits', () => {
    const c = club('7 Iron')
    const shots = Array.from({ length: 20 }, (_, i) => shot(c, 160 + ((i * 7) % 11) - 5, 8 + ((i * 5) % 13) - 6))
    const a = landingArea({ club: c, stats: statsForClub(clubStats(shots, bag), c) })
    expect(a.source).toBe('yours')
    expect(a.along).toBeGreaterThan(155)
    expect(a.along).toBeLessThan(165)
    expect(a.across).toBeGreaterThan(5)
    expect(a.shots).toBe(20)
    expect(a.inside! / a.shots).toBeGreaterThan(0.5)
  })
  it('uses only the distance from shots with no target', () => {
    const c = club('7 Iron')
    const shots = Array.from({ length: 12 }, (_, i) => shot(c, 155 + (i % 5), 0, { aim: undefined, aimYards: undefined, source: '18birdies' }))
    expect(landingArea({ club: c, stats: statsForClub(clubStats(shots, bag), c) }).source).toBe('part')
  })
  it('moves with the wind and the lie, and closes on the map', () => {
    const a = landingArea({ club: club('7 Iron'), stats: undefined, help: -10, drift: 6, lieFactor: 0.9 })
    expect(a.along).toBeCloseTo(161 * 0.9 - 10)
    expect(a.across).toBe(6)
    const ring = landingRing(a, O, at(155))
    expect(ring[0]).toEqual(ring.at(-1))
    expect(yardsBetween(O, ring[0])).toBeCloseTo(Math.hypot(a.along + a.depth, 6), 0)
  })
  it('leaves marked mishits out', () => {
    const c = club('7 Iron')
    const shots = Array.from({ length: 24 }, (_, i) => shot(c, i % 2 ? 160 : 60, 0, i % 2 ? {} : { excluded: true }))
    expect(landingArea({ club: c, stats: statsForClub(clubStats(shots, bag), c) }).along).toBeCloseTo(160, 0)
  })
})

describe('ways to play a shot', () => {
  it('gives one way when there is only one sensible one', () => {
    expect(brief(ways({ toGreen: 155, pick: '7 Iron', approach: true }))).toEqual(['recommended:7 Iron:low'])
    expect(brief(ways({ toGreen: 400, pick: 'Driver', approach: false, onTee: true }))).toEqual(['recommended:Driver:low'])
  })
  it('190 over water with a club you often mishit: lay up, and offer going for it', () => {
    const r = ways({ toGreen: 190, pick: 'Hybrid', approach: true, hazards: [water(150, 170)], shots: shakyHybrid })
    expect(r.map((o) => o.kind)).toEqual(['recommended', 'attack'])
    const [rec, go] = r
    expect(rec.risk.level).toBe('low')
    expect(rec.club.carry + 3).toBeLessThanOrEqual(140)
    expect(rec.why).toMatch(/8 of your last 14 Hybrid shots were mishits/)
    expect(go.club.name).toBe('Hybrid')
    expect(go.risk.level).toBe('high')
    expect(go.mustCarry).toEqual({ hazard: 'water', yards: 170 })
  })
  it('the same shot with a club you strike well stays the call, with the lay-up only when it helps', () => {
    const solid = Array.from({ length: 14 }, () => shot(club('Hybrid'), 195))
    const r = ways({ toGreen: 190, pick: 'Hybrid', approach: true, hazards: [water(140, 160)], shots: solid })
    expect(r.find((o) => o.kind === 'recommended')?.club.name).toBe('Hybrid')
    expect(r.some((o) => o.kind === 'attack')).toBe(false)
  })
  it('takes the longer club when it clears the water and the closest one does not', () => {
    const r = ways({ toGreen: 157, pick: '7 Iron', approach: true, hazards: [water(135, 150)] })
    expect(r.find((o) => o.kind === 'recommended')?.club.name).toBe('6 Iron')
  })
  it('never lays up off a par 3 tee, or attacks from a lie you cannot count on', () => {
    expect(ways({ toGreen: 190, pick: 'Hybrid', approach: true, par3Tee: true, onTee: true, hazards: [water(150, 170)], shots: shakyHybrid }).map((o) => o.kind)).toEqual(['recommended'])
    const r = ways({ toGreen: 165, pick: '6 Iron', approach: true, hazards: [water(130, 145)], doubt: "you can't count on your full distance from deep rough" })
    expect(r.map((o) => o.kind)).toEqual(['recommended'])
    expect(r[0].approach).toBe(false)
  })
  it('from a poor lie, water with lots of room to spare is only some risk', () => {
    const r = ways({ toGreen: 155, pick: '7 Iron', approach: true, hazards: [water(85, 105)], doubt: "you can't count on your full distance from deep rough" })
    expect(r.map((o) => `${o.kind}:${o.risk.level}`)).toEqual(['safe:low', 'recommended:some'])
    expect(r[1].club.name).toBe('7 Iron')
  })
  it('offers the club that stops short, even when that is a wedge', () => {
    const r = ways({ toGreen: 175, pick: '7 Iron', approach: false, hazards: [water(85, 105)], doubt: "you can't count on your full distance from deep rough" })
    expect(r.map((o) => `${o.kind}:${o.club.name}`)).toContain('safe:LW')
  })
  it('never offers a shot that finds the water', () => {
    const r = ways({ toGreen: 420, pick: 'Driver', approach: false, onTee: true, hazards: [water(225, 250)] })
    expect(r.every((o) => !o.risk.finds)).toBe(true)
    expect(r.find((o) => o.kind === 'recommended')!.club.carry).toBeLessThan(215)
  })
  it('leaves a full swing on a short par 4, and leaves driver as the attack', () => {
    const r = ways({ toGreen: 290, pick: 'Driver', approach: false, onTee: true, prefer: 105 })
    expect(r.map((o) => o.kind)).toEqual(['recommended', 'attack'])
    expect(r[0].why).toMatch(/awkward half shot/)
    expect(Math.abs(r[0].leaves! - 105)).toBeLessThanOrEqual(15)
    expect(r[1].club.name).toBe('Driver')
  })
  it('lays up to the distance you chose, but not to one it only worked out', () => {
    const go = { toGreen: 260, pick: '3 Wood', approach: false }
    expect(ways({ ...go, prefer: 105 })[0].club.name).toBe('3 Wood')
    const mine = ways({ ...go, prefer: 80, preferSet: true })[0]
    expect(Math.abs(mine.leaves! - 80)).toBeLessThanOrEqual(12)
  })
  it('does not switch clubs when the hole may bend', () => {
    const r = ways({ toGreen: 290, pick: 'Driver', approach: false, onTee: true, prefer: 105, exact: false })
    expect(r.find((o) => o.kind === 'recommended')?.club.name).toBe('Driver')
    expect(r[0].leaves).toBeUndefined()
  })
  it('a guess can never call side trouble a high risk', () => {
    const side: Hazard = { id: 'l', kind: 'water', a: at(200, 14), b: at(280, 14) }
    const r = ways({ toGreen: 420, pick: 'Driver', approach: false, onTee: true, hazards: [side] })
    const rec = r.find((o) => o.kind === 'recommended')!
    expect(rec.club.name).toBe('Driver')
    expect(rec.risk.level).toBe('some')
    expect(r.find((o) => o.kind === 'safe')!.risk.level).toBe('low')
  })
  it('trouble past the green is a warning, never a reason to lay up', () => {
    const r = ways({ toGreen: 155, pick: '7 Iron', approach: true, hazards: [water(163, 175)] })
    expect(r.map((o) => o.kind)).toEqual(['recommended'])
    expect(r[0].risk.why[0]).toMatch(/past the green/)
  })
  it('never shows a percentage or an expected score', () => {
    const r = ways({ toGreen: 190, pick: 'Hybrid', approach: true, hazards: [water(150, 170)], shots: shakyHybrid })
    expect(JSON.stringify(r.map((o) => [o.why, o.risk.why]))).not.toMatch(/%|expected score/i)
    expect(shotRisk(r[0], 190, fmt).level).toBe('low')
  })
})

describe('favorite distance', () => {
  it('is yours when set, else a full wedge, else a clearly steadier wedge', () => {
    expect(favoriteDistance(bag, [], 90)).toEqual({ yards: 90, from: 'you' })
    expect(favoriteDistance(bag, [])).toMatchObject({ yards: 105, from: 'full' })
    const shots = Array.from({ length: 12 }, (_, i) => [shot(club('GW'), 105 + (i % 2 ? 14 : -14)), shot(club('SW'), 85 + (i % 2 ? 1 : -1))]).flat()
    expect(favoriteDistance(bag, clubStats(shots, bag))).toMatchObject({ yards: 85, from: 'shots' })
  })
})

describe('scoring goals', () => {
  const holes: Hole[] = Array.from({ length: 18 }, (_, i) => ({ number: (i % 9) + 1, par: 4, handicap: i + 1, green: {} }))
  const played = (...s: number[]) => holes.map((_, i) => (s[i] ? { strokes: s[i] } : {}))
  const g = { kind: 'break' as const, target: 89 }
  it('offers what fits the round and only what is known', () => {
    expect(goalChoices(18).map((c) => goalName(c.goal))).toEqual(['Break 100', 'Break 90', 'Break 80'])
    expect(goalChoices(9, 44, 46).map((c) => goalName(c.goal))).toEqual(['Break 50', 'Break 45', 'Break 40', 'Beat Your Best (44)', 'Play to Your Handicap (46)'])
  })
  it('counts strokes in hand against a pace that gives the hard holes more', () => {
    // 89 on a par 72: 17 over, so a stroke on every hole but the easiest.
    const p = goalProgress(g, holes, played(5, 5, 4))!
    expect(p).toMatchObject({ spare: 1, state: 'ahead', left: 75, holesLeft: 15, parLeft: 60 })
    expect(goalLine(p)).toBe('1 stroke in hand. 75 or better on the last 15 holes makes it.')
    expect(goalProgress(g, holes, played(6, 6))!.state).toBe('behind')
  })
  it('knows when it is made, missed or gone', () => {
    expect(goalLine(goalProgress(g, holes, played(...Array(18).fill(4)))!)).toBe('You did it: 72.')
    expect(goalLine(goalProgress(g, holes, played(...Array(18).fill(5)))!)).toBe('You shot 90, 1 stroke over.')
    expect(goalProgress(g, holes, played(...Array(15).fill(6)))!.state).toBe('gone')
  })
  it('works for a goal under par', () => {
    const p = goalProgress({ kind: 'custom', target: 70 }, holes, played(4, 4))!
    expect(p.spare).toBe(0)
  })
  it('never tells you to take on more', () => {
    for (const s of [[4, 4, 4], [7, 7, 7], [5, 5, 5]]) expect(goalAdvice(goalProgress(g, holes, played(...s))!)).not.toMatch(/attack|go for it|risk more/i)
  })
})

describe('saving the new settings', () => {
  const base = { settings: DEFAULT_SETTINGS }
  it('keeps good values and drops bad ones', () => {
    expect(sanitize({ settings: { ...base.settings, approachYards: 90, landingArea: false } }).data.settings).toMatchObject({ approachYards: 90, landingArea: false })
    const s = sanitize({ settings: { units: 'yards', approachYards: 9999 } }).data.settings
    expect(s.approachYards).toBeUndefined()
    expect(s.landingArea).toBe(true)
  })
  it('keeps a round’s goal, and the round when the goal is damaged', () => {
    const round = { id: 'r', courseId: 'x', courseName: 'Millport', nineOrder: [0], tee: 'White', startedAt: 1, finishedAt: 2, scores: [], current: 0 }
    const read = (x: object) => sanitize({ rounds: [{ ...round, ...x }] }).data.rounds[0]
    expect(read({ goal: { kind: 'break', target: 89 }, quiet: true })).toMatchObject({ goal: { kind: 'break', target: 89 }, quiet: true })
    expect(read({ goal: { kind: 'nope', target: 'x' }, quiet: 'yes' })).not.toHaveProperty('goal')
    expect(read({ quiet: 'yes' })).not.toHaveProperty('quiet')
    expect(read({})).not.toHaveProperty('goal')
  })
})
