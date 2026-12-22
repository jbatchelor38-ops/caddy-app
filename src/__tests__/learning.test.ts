import { describe, expect, it } from 'vitest'
import { is18BirdiesFile, mergeImport, NotAn18BirdiesFile, parse18Birdies, stickName } from '../data/import18birdies'
import { defaultBag } from '../domain/bag'
import { clubCode, clubStats, clubTip, distanceSuggestions, insights, matchClub, measureShot, missDepth, missSide, scoring } from '../domain/learning'
import type { LngLat, Shot } from '../domain/types'
import { offset } from '../geo/geo'
import { userDataSignature } from '../state/backup'
import { defaults, sanitize } from '../state/data'
import { justLogged, lastFinished, logShot, markShot, pendingShot, setShotExcluded, undoShot } from '../state/game'
import { yardsBetween } from '../geo/geo'

// Made-up data only: a field in the middle of nowhere, invented ids.
const ORIGIN: LngLat = [-100, 40]
const yd = (y: number) => y * 0.9144

let n = 0
function shot(over: Partial<Shot> & { yards: number; bearing?: number }): Shot {
  const { yards, bearing = 0, ...rest } = over
  // Each shot from its own day, unless a test says otherwise.
  n++
  return { id: `s${Math.random()}`, source: 'app', at: n * 86_400_000, clubName: '7 Iron', from: ORIGIN, to: offset(ORIGIN, yd(yards), bearing), ...rest }
}

describe('club names', () => {
  it('matches the same club written different ways', () => {
    expect(['7 Iron', '7i', '7-iron', 'IRON 7'.toLowerCase().replace('iron 7', '7 iron')].map(clubCode)).toEqual(['7i', '7i', '7i', '7i'])
    expect(['Driver', '1 Wood', '3 Wood', '3w', 'Hybrid', '4 Hybrid', 'PW', 'Pitching Wedge', '52° Wedge', '56° Wedge', '60° Wedge', 'Putter'].map(clubCode))
      .toEqual(['driver', 'driver', '3w', '3w', 'h', '4h', 'pw', 'pw', 'gw', 'sw', 'lw', 'putter'])
  })
  it('finds the bag club, including a lone hybrid', () => {
    const bag = defaultBag()
    expect(matchClub('56° Wedge', bag)?.name).toBe('SW')
    expect(matchClub('4 Hybrid', bag)?.name).toBe('Hybrid')
    expect(matchClub('4 Iron', bag)).toBeUndefined()
  })
  it('names 18Birdies clubs', () => {
    expect(stickName({ type: 'WOOD', number: '1', loftAngle: 0 })).toBe('Driver')
    expect(stickName({ type: 'WOOD', number: '3' })).toBe('3 Wood')
    expect(stickName({ type: 'IRON', number: '8' })).toBe('8 Iron')
    expect(stickName({ type: 'WEDGE', number: 'P' })).toBe('PW')
    expect(stickName({ type: 'WEDGE', number: '51' })).toBe('51° Wedge')
    expect(stickName({ type: 'HYBRID', number: '4' })).toBe('4 Hybrid')
    expect(stickName(null)).toBeUndefined()
  })
})

describe('measuring shots', () => {
  it('works out distance, left/right and long/short against the aim', () => {
    const aim = offset(ORIGIN, yd(150), 0)
    // Finished 150 yd away, 5° right of the line.
    const r = measureShot(shot({ yards: 150, bearing: 5, aim, aimYards: 150 }))!
    expect(r.yards).toBeCloseTo(150, 0)
    expect(r.lateral).toBeCloseTo(150 * Math.sin((5 * Math.PI) / 180), 0)
    expect(r.depth).toBeCloseTo(150 * Math.cos((5 * Math.PI) / 180) - 150, 0)
  })
  it('turns a shot into the wind into its calm-day distance', () => {
    const aim = offset(ORIGIN, yd(150), 0)
    const r = measureShot(shot({ yards: 150, aim, aimYards: 150, playsLike: 165 }))!
    expect(r.stock).toBeCloseTo(165, 0)
  })
  it('ignores a shot that was never marked', () => {
    expect(measureShot({ ...shot({ yards: 100 }), to: undefined })).toBeUndefined()
  })
})

describe('club stats', () => {
  it('averages a club and leaves out mishits and switched-off shots', () => {
    const shots = [148, 152, 150, 155, 145, 60].map((y) => shot({ yards: y }))
    shots.push({ ...shot({ yards: 300 }), excluded: true })
    const [s] = clubStats(shots)
    expect(s.count).toBe(5)
    expect(s.logged).toBe(7)
    expect(s.average).toBeCloseTo(150, 0)
  })
  it('learns a miss to the right and tells the caddy to aim left', () => {
    const aim = offset(ORIGIN, yd(150), 0)
    const degs = [6, 7, 5, 8, 6, 4, 7, 5, 6, 8]
    const none = { hit: 0, left: 0, right: 0, short: 0, long: 0, tracked: 0 }
    // Five shots isn't a pattern yet.
    const [early] = clubStats(degs.slice(0, 5).map((deg) => shot({ yards: 150, bearing: deg, aim, aimYards: 150 })))
    expect(clubTip(early, none, '7 Iron').aimYards).toBe(0)
    const [s] = clubStats(degs.map((deg) => shot({ yards: 150, bearing: deg, aim, aimYards: 150 })))
    expect(s.lateral).toBeGreaterThan(12)
    const tip = clubTip(s, none, '7 Iron')
    // Aim a little left, never the whole 16 yards.
    expect(tip.aimYards).toBe(-5)
    expect(tip.reason).toMatch(/right on average/)
  })
  it("doesn't call a wide scatter a miss", () => {
    const aim = offset(ORIGIN, yd(150), 0)
    const degs = [12, -6, 10, -8, 14, -4, 11, -9, 13, -3]
    const [s] = clubStats(degs.map((deg) => shot({ yards: 150, bearing: deg, aim, aimYards: 150 })))
    expect(clubTip(s, { hit: 0, left: 0, right: 0, short: 0, long: 0, tracked: 0 }, '7 Iron').aimYards).toBe(0)
  })
  it('judges chips against the bag, so they never drag a wedge down', () => {
    const bag = defaultBag()
    const pw = bag.find((c) => clubCode(c.name) === 'pw')!
    const full = Array.from({ length: 10 }, (_, i) => shot({ yards: pw.carry - 12 + (i % 3), clubName: pw.name }))
    const chips = [30, 25, 40, 35, 28, 33, 45, 30, 27, 38, 31, 29].map((y) => shot({ yards: y, clubName: pw.name }))
    const [s] = clubStats([...full, ...chips], bag)
    expect(s.count).toBe(10)
    expect(s.dropped).toBe(12)
    expect(s.average).toBeGreaterThan(pw.carry - 13)
    // Nine full wedges isn't enough to change the bag.
    expect(distanceSuggestions(bag, clubStats(full.slice(0, 9), bag))).toEqual([])
    expect(distanceSuggestions(bag, clubStats(full, bag)).map((x) => x.club.name)).toEqual([pw.name])
  })
  it('suggests a new bag distance only with enough shots, never for woods', () => {
    const bag = defaultBag()
    const irons = [140, 142, 141, 139, 143].map((y) => shot({ yards: y }))
    const drives = [260, 262, 258, 261, 259].map((y) => shot({ yards: y, clubName: 'Driver' }))
    const s = distanceSuggestions(bag, clubStats([...irons, ...drives], bag))
    // GPS says where it stopped: 5 yards come off for roll.
    expect(s.map((x) => [x.club.name, x.yards])).toEqual([['7 Iron', 136]])
    expect(distanceSuggestions(bag, clubStats(irons.slice(0, 4)))).toEqual([])
  })
  it('goes by the middle shot, so a couple of chunks barely move it', () => {
    const bag = defaultBag()
    const seven = bag.find((c) => c.name === '7 Iron')!
    const good = [seven.carry + 5, seven.carry + 6, seven.carry + 4, seven.carry + 5, seven.carry + 7].map((y) => shot({ yards: y }))
    const chunks = [seven.carry * 0.8, seven.carry * 0.78].map((y) => shot({ yards: y }))
    // Mean would say about 7 short; the middle shot says the bag is right.
    expect(distanceSuggestions(bag, clubStats([...good, ...chunks], bag))).toEqual([])
  })
  it('stays quiet after Keep until five more good shots, or the number changes', () => {
    const bag = defaultBag()
    const i = bag.findIndex((c) => c.name === '7 Iron')
    const carry = bag[i].carry
    const short = (n: number) => Array.from({ length: n }, (_, k) => shot({ yards: carry - 15 + (k % 3) }))
    const kept = bag.map((c, j) => (j === i ? { ...c, kept: { carry, shots: 5 } } : c))
    expect(distanceSuggestions(kept, clubStats(short(5), kept))).toEqual([])
    expect(distanceSuggestions(kept, clubStats(short(9), kept))).toEqual([])
    expect(distanceSuggestions(kept, clubStats(short(10), kept)).map((x) => x.club.name)).toEqual(['7 Iron'])
    // Typing a new number into the bag ends the Keep.
    const retyped = kept.map((c, j) => (j === i ? { ...c, carry: carry + 1 } : c))
    expect(distanceSuggestions(retyped, clubStats(short(5), retyped)).map((x) => x.club.name)).toEqual(['7 Iron'])
  })
  it('keeps a sound Keep from storage and drops a broken one', () => {
    const club = { id: 'c1', name: '8 Iron', carry: 150, enabled: true }
    const { data } = sanitize({ bag: [{ ...club, kept: { carry: 150, shots: 7 } }, { ...club, id: 'c2', kept: { carry: 'x', shots: 7 } }, { ...club, id: 'c3', kept: 'yes' }] })
    expect(data.bag.map((c) => c.kept)).toEqual([{ carry: 150, shots: 7 }, undefined, undefined])
  })
})

describe('tendencies', () => {
  it('calls a side only when it clearly wins', () => {
    expect(missSide({ left: 3, right: 10 })).toBeUndefined()
    expect(missSide({ left: 8, right: 20 })).toBe('right')
    expect(missSide({ left: 9, right: 11 })).toBeUndefined()
    expect(missSide({ left: 1, right: 4 })).toBeUndefined()
    expect(missDepth({ short: 30, long: 10 })).toBe('short')
  })
  it('turns counts into advice', () => {
    const fw = { hit: 40, left: 10, right: 30, short: 0, long: 0, tracked: 80 }
    const gr = { hit: 10, left: 10, right: 12, short: 40, long: 8, tracked: 80 }
    const titles = insights(fw, gr, []).map((i) => i.title)
    expect(titles).toContain('Off the tee you miss right')
    expect(titles).toContain('Most of your missed greens are short')
    expect(clubTip(undefined, gr, '7 Iron').takeMore).toBe(true)
  })
  it('averages the last 10 full rounds', () => {
    const rounds = Array.from({ length: 12 }, (_, i) => ({ at: i, strokes: 80 + i, complete: true }))
    rounds.push({ at: 99, strokes: 50, complete: false })
    const s = scoring(rounds)
    expect(s.rounds).toBe(12)
    expect(s.average).toBe(86.5)
    expect(s.best).toBe(80)
  })
})

/** The shape of an 18Birdies data file, with invented values. */
function fakeArchive() {
  const pt = (lat: number, lng: number) => ({ latitude: lat, longitude: lng })
  return {
    myData: {
      accountData: { userName: 'not-read', email: 'not-read@example.com' },
      activityData: {
        roundCount: 3,
        rounds: [
          {
            id: 'round-a', timestamp: 1_700_000_000_000, clubId: { id: 'course-1' }, score: 20, strokes: 92,
            holeStrokes: [5, 4, 6, 5, 4, 5, 6, 4, 5, 5, 6, 4, 5, 5, 6, 4, 4, 5],
            stats: { fairwayMiddles: 5, fairwayLefts: 3, fairwayRights: 5, fairwayShorts: 1, fairwayLongs: 0, fairwayHoleCount: 14,
              gir: 2, girLefts: 3, girRights: 2, girShorts: 8, girLongs: 3, girHoleCount: 18, putts: 34, puttHoleCount: 0 },
            roundHandicap: '24.1',
            shotEntries: [
              { timestamp: 1_700_000_100_000, holeNumber: 1, stickTypeAndNumber: { type: 'WOOD', number: '1', loftAngle: 0 },
                startPoint: pt(40, -100), endPoint: pt(40.002, -100), distanceInYards: 243 },
              { timestamp: 1_700_000_200_000, holeNumber: 1, stickTypeAndNumber: { type: 'PUTTER', number: '', loftAngle: 0 },
                startPoint: pt(40.003, -100), endPoint: pt(40.00301, -100), distanceInYards: 1 },
              { timestamp: 1_700_000_300_000, holeNumber: 2, stickTypeAndNumber: { type: 'IRON', number: '4', loftAngle: 0 },
                startPoint: pt(40.01, -100), endPoint: pt(40.0118, -100), distanceInYards: 196 },
            ],
          },
          {
            // Putts stopped being entered partway: 6 for 9 holes.
            id: 'round-b', timestamp: 1_600_000_000_000, clubId: { id: 'course-2' }, score: 9, strokes: 45,
            holeStrokes: [5, 5, 5, 5, 5, 5, 5, 5, 5], stats: { putts: 6, puttHoleCount: 0, fairwayHoleCount: 7 },
          },
          { id: 'round-c', timestamp: 1_650_000_000_000, clubId: { id: 'course-1' }, strokes: 70, score: 0,
            holeStrokes: [5, 0, 0, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 0, 0, 0], stats: {} },
          'not a round',
        ],
      },
      clubData: { playedClubs: [{ clubId: 'course-1', name: 'Pretend Links' }, { clubId: 'course-2', name: 'Imaginary Pines' }] },
      friendData: { friends: [{ userId: 'x', name: 'not-read' }] },
      chatData: { conversationEntries: [] },
    },
  }
}

describe('18Birdies import', () => {
  const bag = defaultBag()

  it('reads rounds, stats and shots, and nothing personal', () => {
    const r = parse18Birdies(fakeArchive(), bag)
    expect(r.history).toHaveLength(3)
    expect(r.skipped).toBe(1)
    const a = r.history.find((h) => h.id === '18birdies:round-a')!
    expect(a).toMatchObject({ courseName: 'Pretend Links', strokes: 92, toPar: 20, putts: 34, handicap: 24.1, at: 1_700_000_000_000 })
    expect(a.fairways).toEqual({ hit: 5, left: 3, right: 5, short: 1, long: 0, tracked: 14 })
    expect(a.greens).toEqual({ hit: 2, left: 3, right: 2, short: 8, long: 3, tracked: 18 })
    // Partial putts are left out; empty holes become null; no stats, no counts.
    expect(r.history.find((h) => h.id === '18birdies:round-b')!.putts).toBeUndefined()
    expect(r.history.find((h) => h.id === '18birdies:round-b')!.fairways).toBeUndefined()
    expect(r.history.find((h) => h.id === '18birdies:round-c')!.holeStrokes.filter((x) => x === null)).toHaveLength(5)
    // Putts aren't kept as shots; the 4 iron isn't in the default bag.
    expect(r.shots.map((s) => s.clubName)).toEqual(['Driver', '4 Iron'])
    expect(r.shots[0].clubId).toBe(bag[0].id)
    expect(r.unmatchedClubs).toEqual(['4 Iron'])
    expect(JSON.stringify(r)).not.toMatch(/not-read/)
  })

  it('counts only greens with a result, and no-chance greens as misses', () => {
    const file = fakeArchive()
    const rounds = file.myData.activityData.rounds as Record<string, unknown>[]
    rounds[0].stats = { gir: 3, girLefts: 1, girRights: 2, girShorts: 2, girLongs: 0, girNoChances: 2, girHoleCount: 18 }
    const a = parse18Birdies(file, bag).history[0]
    expect(a.greens).toEqual({ hit: 3, left: 1, right: 2, short: 2, long: 0, tracked: 10 })
  })

  it('skips repeated or broken rounds and wild shots', () => {
    const file = fakeArchive()
    const rounds = file.myData.activityData.rounds as Record<string, unknown>[]
    rounds.push({ ...rounds[0] }, { ...rounds[0], id: 'x'.repeat(100) }, { ...rounds[0], id: 'future', timestamp: Date.now() + 1e10 })
    const entries = rounds[0].shotEntries as Record<string, unknown>[]
    entries.push({ ...entries[0], endPoint: { latitude: 41, longitude: -100 } })
    const r = parse18Birdies(file, bag)
    expect(r.history).toHaveLength(3)
    expect(r.skipped).toBe(4)
    expect(r.shots).toHaveLength(2)
  })

  it('refuses a file that is something else', () => {
    expect(is18BirdiesFile({ app: 'caddy' })).toBe(false)
    expect(() => parse18Birdies({ app: 'caddy' }, bag)).toThrow(NotAn18BirdiesFile)
  })

  it('adds nothing when the same file is imported twice', () => {
    const imp = parse18Birdies(fakeArchive(), bag)
    const once = mergeImport(defaults(), imp)
    expect([once.rounds, once.shots]).toEqual([3, 2])
    const twice = mergeImport(once.data, imp)
    expect([twice.rounds, twice.shots]).toEqual([0, 0])
    expect(twice.data.history).toHaveLength(3)
  })

  it('survives being saved and loaded again', () => {
    const { data } = mergeImport(defaults(), parse18Birdies(fakeArchive(), bag))
    const again = sanitize(JSON.parse(JSON.stringify(data)))
    expect(again.dropped).toEqual([])
    expect(again.data.history).toEqual(data.history)
    expect(again.data.shots).toEqual(data.shots)
  })
})

describe('logging shots in a round', () => {
  const round = { id: 'r1', courseId: 'c', courseName: 'X', nineOrder: [0], tee: 'White', startedAt: 1, scores: [], current: 0 }
  const club = defaultBag()[5]

  it('finishes the last shot where the next one starts', () => {
    let d = defaults()
    d = logShot(d, round, { club, from: ORIGIN, aim: offset(ORIGIN, yd(150), 0), aimYards: 150, playsLike: 158, hole: 0 }, yardsBetween)
    expect(pendingShot(d, round, 0)?.clubName).toBe('7 Iron')
    const next = offset(ORIGIN, yd(146), 3)
    d = logShot(d, round, { club: defaultBag()[11], from: next, hole: 0 }, yardsBetween)
    expect(d.shots[0].to).toEqual(next)
    expect(d.shots).toHaveLength(2)
    expect(pendingShot(d, round, 0, Date.now() + 60 * 60 * 1000)).toBeUndefined()
    d = markShot(d, d.shots[1].id, offset(next, 20, 0))
    expect(pendingShot(d, round, 0)).toBeUndefined()
  })

  it("doesn't join shots that are too far apart to be one shot", () => {
    let d = logShot(defaults(), round, { club, from: ORIGIN, hole: 0 }, yardsBetween)
    d = logShot(d, round, { club, from: offset(ORIGIN, yd(600), 0), hole: 0 }, yardsBetween)
    expect(d.shots[0].to).toBeUndefined()
  })

  it('never joins a shot to one on the next hole', () => {
    let d = logShot(defaults(), round, { club, from: ORIGIN, hole: 1 }, yardsBetween)
    expect(pendingShot(d, round, 2)).toBeUndefined()
    d = logShot(d, round, { club, from: offset(ORIGIN, yd(60), 90), hole: 2 }, yardsBetween)
    expect(d.shots[0].to).toBeUndefined()
  })

  it('shows the shot you just logged, with its own club, until you walk away', () => {
    const iron = defaultBag()[5]
    let d = logShot(defaults(), round, { club: iron, from: ORIGIN, hole: 3 }, yardsBetween)
    expect(justLogged(d, round, 3, offset(ORIGIN, yd(4), 0), yardsBetween)?.clubName).toBe(iron.name)
    expect(justLogged(d, round, 3, offset(ORIGIN, yd(40), 0), yardsBetween)).toBeUndefined()
    d = markShot(d, d.shots[0].id, offset(ORIGIN, yd(150), 0))
    expect(justLogged(d, round, 3, ORIGIN, yardsBetween)).toBeUndefined()
  })

  it('undo takes the shot back and un-finishes the one before', () => {
    let d = logShot(defaults(), round, { club, from: ORIGIN, hole: 0 }, yardsBetween)
    const next = offset(ORIGIN, yd(150), 0)
    d = logShot(d, round, { club, from: next, hole: 0 }, yardsBetween)
    expect(d.shots[0].to).toEqual(next)
    d = undoShot(d, d.shots[1].id)
    expect(d.shots).toHaveLength(1)
    expect(d.shots[0].to).toBeUndefined()
    expect(pendingShot(d, round, 0)?.id).toBe(d.shots[0].id)
  })
  it('offers the last finished shot on this hole for a quick Mishit', () => {
    let d = logShot(defaults(), round, { club, from: ORIGIN, hole: 4 }, yardsBetween)
    expect(lastFinished(d, round, 4)).toBeUndefined()
    d = markShot(d, d.shots[0].id, offset(ORIGIN, yd(120), 0))
    expect(lastFinished(d, round, 4)?.id).toBe(d.shots[0].id)
    expect(lastFinished(d, round, 5)).toBeUndefined()
    expect(lastFinished(d, round, 4, Date.now() + 60 * 60 * 1000)).toBeUndefined()
    d = setShotExcluded(d, d.shots[0].id, true)
    expect(clubStats(d.shots)[0].count).toBe(0)
  })
})

describe('saved data with shots', () => {
  it('drops broken shots and keeps good ones', () => {
    const good = shot({ yards: 100 })
    const { data, dropped } = sanitize({ shots: [good, { id: 1 }, { ...good, id: 'x', from: 'nope' }], history: [{ id: 'h', source: 'other' }] })
    expect(data.shots).toEqual([good])
    expect(dropped).toEqual(['2 shot(s)', '1 past round(s)'])
  })
  it("leaves an old backup's fingerprint alone until there are shots", () => {
    const d = defaults()
    const before = userDataSignature(d)
    expect(userDataSignature({ ...d, shots: [], history: [] })).toBe(before)
    expect(userDataSignature({ ...d, shots: [shot({ yards: 100 })] })).not.toBe(before)
  })
})
