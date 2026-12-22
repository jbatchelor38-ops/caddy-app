import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { clubStats, distanceSuggestions, statsForClub, weakGps } from '../domain/learning'
import { clubsForLie, playedLie, punchClub, sandClub } from '../domain/lie'
import { byLie, isRisky, lieFactor, realWorld, recentTrend, steadierClub } from '../domain/profile'
import { hazardsInPlay, planShot } from '../domain/strategy'
import type { Hazard, LngLat, Round, Shot } from '../domain/types'
import { offset, yardsBetween } from '../geo/geo'
import { userDataSignature } from '../state/backup'
import { ballKey, ballSpot } from '../state/ball'
import { defaults, sanitize } from '../state/data'
import { atMyBall, logShot, setShotUse, shotUse, undoBallPress } from '../state/game'
import { caddyAdvice } from '../state/round'
import type { holeView } from '../state/round'

// Made-up data only: a field in the middle of nowhere.
const ORIGIN: LngLat = [-100, 40]
const at = (yards: number, bearing = 0) => offset(ORIGIN, yards * 0.9144, bearing)
const DAY = 86_400_000
let n = 0
const shot = (clubName: string, yards: number, over: Partial<Shot> = {}): Shot => {
  n++
  return { id: `s${n}`, source: 'app', at: n * DAY, clubName, from: ORIGIN, to: at(yards), ...over }
}
const many = (k: number, club: string, yards: number, over: Partial<Shot> = {}) => Array.from({ length: k }, (_, i) => shot(club, yards + (i % 3) - 1, over))
const bag = defaultBag()
const club = (name: string) => bag.find((c) => c.name === name)!

const view = (yards: number, tee?: LngLat, hazards?: Hazard[]) =>
  ({ hole: { number: 1, par: 4, green: { middle: at(yards) }, tee, hazards }, idx: 0 }) as unknown as ReturnType<typeof holeView>
const advise = (yards: number, cond: Parameters<typeof caddyAdvice>[5] = {}, tee?: LngLat) => caddyAdvice(defaults(), view(yards, tee), ORIGIN, 'good', undefined, cond)

describe('lie and club choice', () => {
  it('changes nothing until a lie is set', () => {
    for (const y of [8, 30, 100, 155, 190, 260]) {
      expect(advise(y, { lie: 'fairway' }).advice?.label).toBe(advise(y).advice?.label)
    }
  })
  it('only picks the driver off the tee, lie or no lie', () => {
    for (const y of [215, 230, 240, 300]) expect(advise(y).advice?.club?.name).not.toBe('Driver')
    expect(advise(240, { lie: 'tee' }).advice?.club?.name).toBe('Driver')
    expect(advise(240, {}, at(3)).advice?.club?.name).toBe('Driver')
  })
  it('keeps to lofted clubs from deep rough and lays up when they cannot reach', () => {
    const a = advise(190, { lie: 'deepRough' })
    expect(a.advice?.kind).toBe('layup')
    expect(a.advice?.club?.name).toBe('7 Iron')
    expect(advise(135, { lie: 'deepRough' }).advice?.club?.name).toBe('9 Iron')
    expect(clubsForLie(bag, 'fairwayBunker')[0].name).toBe('6 Iron')
    expect(clubsForLie(bag, 'lightRough').some((c) => c.name === 'Driver')).toBe(false)
  })
  it('falls back to the whole bag when no club suits the lie', () => {
    const woods = bag.filter((c) => /Driver|Wood/.test(c.name))
    expect(clubsForLie(woods, 'deepRough')).toEqual(woods)
  })
  it('splashes from a greenside bunker, but plays a far one as a full shot', () => {
    expect(advise(20, { lie: 'greensideBunker' }).advice?.label).toBe('Splash: SW')
    expect(advise(10, { lie: 'greensideBunker' }).advice?.kind).toBe('pitch')
    expect(playedLie('greensideBunker', 150)).toBe('fairwayBunker')
    expect(advise(135, { lie: 'greensideBunker' }).advice?.club?.name).toBe('9 Iron')
    expect(sandClub(bag.filter((c) => c.name !== 'SW'))?.name).toBe('LW')
  })
  it('punches out of trouble whatever the distance, and never putts from the rough', () => {
    expect(advise(230, { lie: 'recovery' }).advice?.label).toBe('Punch out: 7 Iron')
    expect(advise(90, { lie: 'recovery' }).advice?.club?.name).toBe('7 Iron')
    expect(punchClub(bag.filter((c) => c.name !== '7 Iron'))?.name).toMatch(/[68] Iron/)
    expect(advise(10, { lie: 'deepRough' }).advice?.label).toBe('Chip: SW')
    expect(advise(10).advice?.kind).toBe('putt')
  })
  it('believes you about the tee, either way', () => {
    expect(advise(400, { lie: 'tee' }).advice?.club?.name).toBe('Driver')
    expect(advise(400, { lie: 'lightRough' }, ORIGIN).advice?.club?.name).toBe('3 Wood')
  })
  it('takes the longer of two clubs uphill', () => {
    const a = advise(150, { uphill: true })
    expect([a.advice?.club?.name, a.clubUpReason]).toEqual(['7 Iron', 'uphill'])
  })
})

describe('what a lie costs, from your own shots only', () => {
  const clean = many(6, '7 Iron', 160)
  const rough = (k: number, y = 140) => many(k, '7 Iron', y, { lie: 'deepRough' })
  it('says nothing with too few shots', () => {
    const shots = [...clean, ...rough(7)]
    expect(lieFactor(shots, clubStats(shots, bag), 'deepRough')).toBeUndefined()
  })
  it('counts the difference once there are eight, and takes more club', () => {
    const shots = [...clean, ...rough(8)]
    const r = lieFactor(shots, clubStats(shots, bag), 'deepRough')!
    expect(r.factor).toBeCloseTo(140 / 160, 2)
    expect(lieFactor(shots, clubStats(shots, bag), 'lightRough')).toBeUndefined()
    // 120 yd: a PW normally, a 9 Iron when the rough takes 12%.
    expect(advise(120, { lie: 'deepRough' }).advice?.club?.name).toBe('PW')
    expect(advise(120, { lie: 'deepRough', lieFactor: r.factor }).advice?.club?.name).toBe('9 Iron')
  })
  it('never plans on a flyer', () => {
    const shots = [...clean, ...rough(8, 175)]
    expect(lieFactor(shots, clubStats(shots, bag), 'deepRough')?.factor).toBe(1)
  })
  it('keeps rough and sand out of clean distances', () => {
    const shots = [...clean, ...rough(8)]
    const s = statsForClub(clubStats(shots, bag), club('7 Iron'))!
    expect([s.count, s.logged, Math.round(s.middle)]).toEqual([6, 14, 160])
    expect(byLie(shots, club('7 Iron')).map((x) => [x.lie, x.shots])).toEqual([['deepRough', 8]])
  })
})

describe('clean strikes and every swing', () => {
  it('counts mishits in the odds but not in the distance', () => {
    const shots = [...many(8, '7 Iron', 160), ...many(4, '7 Iron', 60, { excluded: true })]
    const s = statsForClub(clubStats(shots, bag), club('7 Iron'))
    expect(Math.round(s!.middle)).toBe(160)
    const p = realWorld(shots, club('7 Iron'), s)!
    expect([p.shots, p.mishits, p.confidence]).toEqual([12, 4, 'fair'])
    expect(p.low).toBeLessThan(70)
  })
  it('leaves out part swings, punches and short targets', () => {
    const shots = [
      ...many(8, '7 Iron', 160),
      ...many(3, '7 Iron', 70, { excluded: true, partial: true }),
      ...many(3, '7 Iron', 70, { lie: 'recovery' }),
      ...many(3, '7 Iron', 70, { aim: at(75), aimYards: 75 }),
      ...many(5, 'SW', 30),
    ]
    expect(realWorld(shots, club('7 Iron'), undefined)).toMatchObject({ shots: 8, mishits: 0 })
    expect(realWorld(shots, club('SW'), undefined)).toBeUndefined()
  })
  it('counts an unmarked top with a long club', () => {
    expect(realWorld([...many(8, 'Hybrid', 195), ...many(2, 'Hybrid', 60)], club('Hybrid'), undefined)?.mishits).toBe(2)
  })
  it('judges the newest 30, so an old swing fades', () => {
    const shots = [...many(20, '7 Iron', 60, { excluded: true }), ...many(30, '7 Iron', 160)]
    expect(realWorld(shots, club('7 Iron'), undefined)).toMatchObject({ shots: 30, mishits: 0 })
  })
  const wild = [...many(6, 'Driver', 250), ...many(6, 'Driver', 80)]
  it('drives with the steadier club only when your shots clearly say so', () => {
    const steady = [...wild, ...many(11, '3 Wood', 225), shot('3 Wood', 90)]
    const s = steadierClub(club('Driver'), bag, steady, clubStats(steady, bag))
    expect([s?.club.name, s?.instead.name]).toEqual(['3 Wood', 'Driver'])
    expect(s?.why).toBe('6 of your last 12 Driver shots were mishits, against 1 of 12 with your 3 Wood.')
    const few = [...wild, ...many(9, '3 Wood', 225)]
    expect(steadierClub(club('Driver'), bag, few, clubStats(few, bag))).toBeUndefined()
    const both = [...wild, ...many(8, '3 Wood', 225), ...many(4, '3 Wood', 90)]
    expect(steadierClub(club('Driver'), bag, both, clubStats(both, bag))).toBeUndefined()
    const good = many(12, 'Driver', 250)
    expect(steadierClub(club('Driver'), bag, good, clubStats(good, bag))).toBeUndefined()
  })
  it('puts that club in the advice off the tee', () => {
    const steady = [...wild, ...many(12, '3 Wood', 225)]
    const stats = clubStats(steady, bag)
    const a = advise(400, { lie: 'tee', steadier: (c, choices) => steadierClub(c, choices, steady, stats) })
    expect([a.advice?.label, a.advice?.kind]).toEqual(['3 Wood', 'driver'])
  })
  it('spots a real change in your distance, not scatter', () => {
    const shots = [...many(12, '7 Iron', 150), ...many(10, '7 Iron', 162)]
    expect(recentTrend(shots, club('7 Iron'), bag)?.yards).toBe(12)
    expect(recentTrend(many(22, '7 Iron', 155), club('7 Iron'), bag)).toBeUndefined()
    expect(recentTrend(shots.slice(0, 15), club('7 Iron'), bag)).toBeUndefined()
  })
})

describe('water in front', () => {
  const water: Hazard = { id: 'w', kind: 'water', a: at(110), b: at(130) }
  const plan = (doubt?: string, lieFactor?: number) =>
    planShot({ from: ORIGIN, green: at(155), club: club('7 Iron'), approach: true, hazards: hazardsInPlay([water], ORIGIN, at(155)), bag, doubt, lieFactor })
  it('is no warning for a sure strike that carries it', () => {
    expect(plan().warning).toBeUndefined()
  })
  it('warns when the club or the lie cannot be counted on, with the safe play', () => {
    const p = plan('8 of your last 14 7 Iron shots were mishits')
    expect(p.warning).toContain('8 of your last 14')
    expect(p.safer).toBeDefined()
    expect(p.more).toBeUndefined()
    expect(p.warning).toContain(p.safer!.name)
  })
  it('warns on a lay-up over water too', () => {
    const lay = (doubt?: string) => planShot({ from: ORIGIN, green: at(260), club: club('7 Iron'), approach: false, hazards: hazardsInPlay([{ ...water, a: at(90), b: at(105) }], ORIGIN, at(260)), bag, doubt })
    expect(lay().warning).toBeUndefined()
    expect(lay('you can\u2019t count on it').warning).toMatch(/crosses from 90 yd to 105 yd, and you can.t count on it/)
    expect(lay('x').safer?.name).toBe('LW')
  })
  it('counts the shorter carry from the lie', () => {
    expect(plan(undefined, 0.8).warning).toContain('124')
  })
  it('leaves bunkers alone', () => {
    const p = planShot({ from: ORIGIN, green: at(155), club: club('7 Iron'), approach: true, hazards: hazardsInPlay([{ ...water, kind: 'bunker' }], ORIGIN, at(155)), bag, doubt: 'x' })
    expect(p.warning).toBeUndefined()
  })
  it('needs ten swings before it calls a club risky', () => {
    const p = { shots: 9, mishits: 8, rate: 8 / 9, low: 0, high: 0, aimed: 0, left: 0, right: 0, confidence: 'early' as const }
    expect(isRisky(p)).toBe(false)
    expect(isRisky({ ...p, shots: 10, rate: 0.4 })).toBe(true)
  })
})

describe('steadier learning', () => {
  const suggest = (shots: Shot[]) => distanceSuggestions(bag, clubStats(shots, bag)).map((s) => s.club.name)
  it('never changes a number because of one round', () => {
    const odd = many(12, '7 Iron', 140, { roundId: 'windy' })
    expect(suggest(odd)).toEqual([])
    expect(suggest([...odd, ...many(4, '7 Iron', 160)])).toEqual([])
    expect(suggest([...odd, ...many(4, '7 Iron', 140)])).toEqual(['7 Iron'])
  })
  it('goes by the newest shots when an old swing disagrees', () => {
    expect(suggest([...many(40, '7 Iron', 142), ...many(30, '7 Iron', 160)])).toEqual([])
  })
  it('leaves out shots GPS could not place, and keeps older ones with no reading', () => {
    expect(weakGps(shot('SW', 80, { fromError: 15, toError: 15 }))).toBe(true)
    expect(weakGps(shot('Driver', 250, { fromError: 15, toError: 15 }))).toBe(false)
    expect(weakGps(shot('SW', 80))).toBe(false)
    expect(clubStats(many(5, '7 Iron', 100, { fromError: 20, toError: 20 }), bag)[0].count).toBe(0)
  })
})

describe('the lie belongs to one ball', () => {
  const round = { id: 'r1', courseId: 'c', courseName: 'C', nineOrder: [0], tee: 'White', startedAt: 1, scores: [], current: 0 } as Round
  const now = Date.now()
  const pick = { lie: 'deepRough' as const, stance: 'up' as const, key: ballKey(round, 0), setAt: now, at: ORIGIN }
  const seven = club('7 Iron')
  it('lasts while you stand there, and not on another hole or at another ball', () => {
    const d = defaults()
    expect(ballSpot(d, round, 0, at(5), pick, false)).toEqual({ lie: 'deepRough', stance: 'up', picked: true })
    expect(ballSpot(d, round, 0, at(60), pick, false)).toEqual({ picked: false })
    expect(ballSpot(d, round, 1, ORIGIN, pick, false)).toEqual({ picked: false })
    expect(ballSpot(d, round, 0, ORIGIN, undefined, true)).toEqual({ lie: 'tee', picked: false })
  })
  it('goes with the shot, and does not follow a chunk 15 yards on', () => {
    const d = defaults()
    const b = ballSpot(d, round, 0, ORIGIN, pick, false)
    const hit = atMyBall(d, round, { hole: 1, here: ORIGIN, club: seven, startNew: true, lie: b.lie, stance: b.stance, error: 6.4 }, yardsBetween, now + 1000)
    expect(hit.data.shots[0]).toMatchObject({ lie: 'deepRough', stance: 'up', fromError: 6 })
    expect(ballSpot(hit.data, round, 0, ORIGIN, pick, false).shot?.id).toBe(hit.started)
    expect(ballSpot(hit.data, round, 0, at(15), pick, false)).toEqual({ picked: false })
    const next = atMyBall(hit.data, round, { hole: 1, here: at(15), club: seven, startNew: true, error: 4 }, yardsBetween, now + 2000)
    expect(next.data.shots[0].toError).toBe(4)
    expect(next.data.shots[1].lie).toBeUndefined()
    // Undo gives the finish back, accuracy and all.
    expect(undoBallPress(next.data, next).shots).toEqual(hit.data.shots)
  })
  it('is kept by the Caddy tab too', () => {
    const d = logShot(defaults(), round, { club: seven, from: ORIGIN, hole: 1, lie: 'fairway', error: 5 }, yardsBetween, now)
    expect(d.shots[0]).toMatchObject({ lie: 'fairway', fromError: 5 })
  })
})

describe('saving', () => {
  it('keeps new shot fields, drops broken ones, and reads old shots as they were', () => {
    const old = { id: 'a', source: 'app', at: 5, clubName: '7 Iron', from: ORIGIN, to: at(150), excluded: true }
    const { data } = sanitize({ shots: [old, { ...old, id: 'b', partial: true, lie: 'deepRough', stance: 'up', fromError: 5, toError: 7 }, { ...old, id: 'c', lie: 'toString', stance: 4, fromError: 'x' }] })
    expect(data.shots[0]).toEqual(old)
    expect(data.shots[1]).toMatchObject({ partial: true, lie: 'deepRough', stance: 'up', fromError: 5, toError: 7 })
    expect(data.shots[2]).toEqual({ ...old, id: 'c' })
  })
  it('switches a shot between the three kinds', () => {
    const d = { ...defaults(), shots: [shot('7 Iron', 90)] }
    const id = d.shots[0].id
    const part = setShotUse(d, id, 'part')
    expect(shotUse(part.shots[0])).toBe('part')
    expect(shotUse(setShotUse(part, id, 'mishit').shots[0])).toBe('mishit')
    expect(setShotUse(part, id, 'clean').shots).toEqual(d.shots)
  })
  it('counts a lie as something to back up, without disturbing older backups', () => {
    const s = shot('7 Iron', 150)
    const sig = (x: Shot) => userDataSignature({ ...defaults(), shots: [x] })
    expect(sig({ ...s, lie: 'deepRough' })).not.toBe(sig(s))
  })
})
