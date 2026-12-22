import { describe, expect, it } from 'vitest'
import { defaultBag } from '../domain/bag'
import { knownHandicap, planRound, strokesPerHole } from '../domain/gameplan'
import type { Hazard, Hole, LngLat } from '../domain/types'
import { offset } from '../geo/geo'

const yd = (n: number) => n * 0.9144
/** Made-up holes running north from made-up tees. */
const at = (tee: LngLat, along: number, across = 0): LngLat => offset(offset(tee, yd(along), 0), yd(Math.abs(across)), across >= 0 ? 90 : -90)
function hole(number: number, par: number, length: number, handicap: number, hazards?: (tee: LngLat) => Hazard[]): Hole {
  const tee: LngLat = [-100 + number * 0.01, 40]
  return { number, par, handicap, tee, green: { middle: at(tee, length) }, ...(hazards ? { hazards: hazards(tee) } : {}) }
}

describe('handicap strokes', () => {
  it('gives strokes on the hardest holes first', () => {
    const holes = Array.from({ length: 18 }, (_, i) => hole(i + 1, 4, 380, i + 1))
    const s = strokesPerHole(holes, 24)
    expect(s.reduce((a, b) => a + b, 0)).toBe(24)
    expect(s[0]).toBe(2)
    expect(s[5]).toBe(2)
    expect(s[6]).toBe(1)
    expect(strokesPerHole(holes, undefined).every((x) => x === 0)).toBe(true)
  })
  it('halves the handicap for nine holes', () => {
    const holes = Array.from({ length: 9 }, (_, i) => hole(i + 1, 4, 380, i * 2 + 1))
    expect(strokesPerHole(holes, 24).reduce((a, b) => a + b, 0)).toBe(12)
  })
  it('uses the newest handicap it knows', () => {
    expect(knownHandicap([{ at: 1, handicap: 20 }, { at: 3, handicap: 24.1 }, { at: 5 }])).toBe(24.1)
    // A nine-hole round's figure isn't an index.
    expect(knownHandicap([{ at: 1, handicap: 20, holeStrokes: Array(18).fill(5) }, { at: 3, handicap: 30, holeStrokes: Array(9).fill(5) }])).toBe(20)
  })
})

describe('game plan', () => {
  const bag = defaultBag()

  it('plays safe where water crosses where the drive lands, and takes a club that stays short of it', () => {
    const p = planRound({
      tee: 'White',
      bag,
      holes: [{ nineName: 'Front', hole: hole(1, 4, 390, 3, (t) => [{ id: 'w', kind: 'water', a: at(t, 222, -30), b: at(t, 222, 30) }]) }],
    })
    const h = p.holes[0]
    expect(h.mode).toBe('safe')
    expect(h.club?.name).toBe('Hybrid')
    expect(h.notes[0]).toBe('Play safe: water crosses at about 216 yd. Take the trouble out of play.')
  })
  it('doesn\u2019t play safe for a pond everyone carries', () => {
    const p = planRound({ tee: 'White', bag, holes: [{ nineName: 'F', hole: hole(1, 4, 390, 9, (t) => [{ id: 'w', kind: 'water', a: at(t, 50, -20), b: at(t, 50, 20) }]) }] })
    expect(p.holes[0].mode).toBe('attack')
    expect(p.holes[0].club?.name).toBe('Driver')
  })
  it('stays steady until the hazards are mapped', () => {
    const p = planRound({ tee: 'White', bag, holes: [{ nineName: 'Front', hole: hole(2, 3, 155, 17) }] })
    expect(p.holes[0].mode).toBe('steady')
    expect(p.holes[0].notes[0]).toMatch(/^No hazards mapped yet/)
    expect(p.holes[0].club?.name).toBe('7 Iron')
  })
  it('on a par 3 with water in front, the club line is the club that carries it', () => {
    const p = planRound({ tee: 'White', bag, holes: [{ nineName: 'F', hole: hole(3, 3, 160, 11, (t) => [{ id: 'w', kind: 'water', a: at(t, 150, -20), b: at(t, 150, 20) }]) }] })
    const h = p.holes[0]
    expect(h.mode).toBe('safe')
    expect(h.club?.name).toBe('6 Iron')
    expect(h.notes.some((n) => n.startsWith('Water in front takes 156 yd to clear'))).toBe(true)
  })
  it('lays up on a short par 4 to leave a full swing', () => {
    const p = planRound({ tee: 'White', bag, holes: [{ nineName: 'F', hole: hole(4, 4, 285, 15, (t) => [{ id: 'b', kind: 'bunker', a: at(t, 270, 20) }]) }] })
    const h = p.holes[0]
    expect(h.club?.name).not.toBe('Driver')
    expect(h.notes.some((n) => n.startsWith('Driver leaves an awkward half shot.'))).toBe(true)
  })
  it('plays a long par 5 in three, and doesn\u2019t play safe for water by the green', () => {
    const p = planRound({ tee: 'White', bag, holes: [{ nineName: 'F', hole: hole(5, 5, 520, 13, (t) => [{ id: 'w', kind: 'water', a: at(t, 500, -25), b: at(t, 530, -25) }]) }] })
    const h = p.holes[0]
    expect(h.mode).toBe('attack')
    expect(h.notes.some((n) => /^Three easy shots: then your .+, leaving about \d+ yd for a full swing\.$/.test(n))).toBe(true)
  })
  it('sets your par and target from the handicap, and says how you usually score', () => {
    const holes = [hole(1, 4, 400, 1, (t) => [{ id: 'b', kind: 'bunker', a: at(t, 230, 20) }]), hole(2, 5, 500, 2), hole(3, 3, 150, 3)]
    const p = planRound({ tee: 'White', bag, handicap: 18, holes: holes.map((h) => ({ hole: h, nineName: 'F' })), history: [[6, 5, 6], [], [4]] })
    expect(p.target).toBe(p.par + 3)
    expect(p.holes[0].yourPar).toBe(5)
    expect(p.holes[0].mode).toBe('steady')
    expect(p.holes[0].average).toBe(5.7)
    expect(p.holes[0].notes.at(-1)).toBe('You average 5.7 here (3 rounds), 0.7 over your par of 5.')
    expect(p.holes[2].average).toBeUndefined()
  })
  it('only calls a hole hard when the card has stroke indexes', () => {
    const plain = (n: number): Hole => ({ ...hole(n, 4, 380, 1), handicap: undefined })
    const p = planRound({ tee: 'White', bag, handicap: 18, holes: [plain(1), plain(2), plain(3)].map((h) => ({ hole: h, nineName: 'F' })) })
    expect(p.holes.some((h) => h.notes.some((x) => x.startsWith('One of the hardest')))).toBe(false)
  })
  it('points you to the bag when no clubs are on', () => {
    const p = planRound({ tee: 'White', bag: [], holes: [{ nineName: 'F', hole: hole(1, 4, 380, 1) }] })
    expect(p.holes[0].notes.some((n) => n.startsWith('Add your clubs'))).toBe(true)
  })
  it('asks you to map a hole it knows nothing about', () => {
    const p = planRound({ tee: 'White', bag, holes: [{ nineName: 'F', hole: { number: 9, par: 4, green: {} } }] })
    expect(p.holes[0].mapped).toBe(false)
    expect(p.holes[0].notes[0]).toMatch(/^Not mapped yet/)
  })
  it('uses the Course Handicap from the ratings when it has one', () => {
    const holes = [hole(1, 4, 360, 1), hole(2, 3, 150, 9), hole(3, 5, 480, 5)]
    const p = planRound({ tee: 'White', bag, handicap: 24, courseStrokes: 2, holes: holes.map((h) => ({ hole: h, nineName: 'F' })) })
    expect(p.target).toBe(14)
    expect(p.holes.map((h) => h.strokes)).toEqual([1, 0, 1])
  })
})
