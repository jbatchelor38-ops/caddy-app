import { describe, expect, it } from 'vitest'
import { applyOsmHoles, parseOsm } from '../data/osm'
import type { OsmElement } from '../data/osm'
import { starHillCourse } from '../data/starHill'
import { defaultBag, suggestClub } from '../domain/bag'
import { isGreenInRegulation, roundHoles, scoreName, toParLabel, totals } from '../domain/scoring'
import type { Round } from '../domain/types'

describe('club suggestion', () => {
  const bag = defaultBag()
  it('picks the shortest club that carries the distance', () => {
    expect(suggestClub(bag, 150)?.club.name).toBe('7 Iron')
  })
  it('offers the next club down when the shot is in between', () => {
    const a = suggestClub(bag, 149)!
    expect(a.club.name).toBe('7 Iron')
    expect(a.alternative?.name).toBe('8 Iron')
  })
  it('falls back to the longest club for long shots', () => {
    expect(suggestClub(bag, 400)?.club.name).toBe('Driver')
  })
  it('skips clubs left out of the bag', () => {
    const b = bag.map((c) => (c.name === '7 Iron' ? { ...c, enabled: false } : c))
    expect(suggestClub(b, 150)?.club.name).toBe('6 Iron')
  })
})

describe('Star Hill scorecard', () => {
  it('has two nines that add up to par 72', () => {
    const c = starHillCourse()
    expect(c.nines.map((n) => n.name)).toEqual(['Lakes', 'Pines'])
    expect(c.nines.flatMap((n) => n.holes).reduce((s, h) => s + h.par, 0)).toBe(72)
  })
})

describe('scoring', () => {
  const course = starHillCourse()
  const round: Round = {
    id: 'r', courseId: course.id, courseName: course.name, nineOrder: [1, 0], tee: 'White',
    startedAt: 0, current: 0, scores: Array.from({ length: 18 }, () => ({})),
  }
  it('plays the nines in the chosen order', () => {
    const holes = roundHoles(round, course)
    expect(holes[0].par).toBe(course.nines[1].holes[0].par)
    expect(holes[9]).toBe(course.nines[0].holes[0])
  })
  it('totals strokes, putts, fairways and greens', () => {
    const holes = roundHoles(round, course)
    // Pines 1 is a par 4: 4 strokes, 2 putts, fairway hit -> GIR
    round.scores[0] = { strokes: 4, putts: 2, fairway: 'hit' }
    // Pines 2 is a par 5: 7 strokes, 3 putts, missed left
    round.scores[1] = { strokes: 7, putts: 3, fairway: 'left' }
    const t = totals(holes, round.scores)
    expect(t.strokes).toBe(11)
    expect(t.parPlayed).toBe(9)
    expect(toParLabel(t.strokes, t.parPlayed)).toBe('+2')
    expect(t.fairwaysHit).toBe(1)
    expect(t.fairwayChances).toBe(2)
    expect(t.greensInReg).toBe(1)
    expect(isGreenInRegulation(holes[1], round.scores[1])).toBe(false)
  })
  it('names scores', () => {
    expect(scoreName(3, 4)).toBe('birdie')
    expect(scoreName(6, 4)).toBe('double')
  })
})

describe('OpenStreetMap import', () => {
  const g = (pts: [number, number][]) => pts.map(([lon, lat]) => ({ lon, lat }))
  const elements: OsmElement[] = [
    { type: 'way' as const, id: 1, tags: { golf: 'hole', ref: '1', par: '4' }, geometry: g([[-77.06, 34.70], [-77.06, 34.703]]) },
    {
      type: 'way' as const, id: 2, tags: { golf: 'green' },
      geometry: g([[-77.0602, 34.7029], [-77.0598, 34.7029], [-77.0598, 34.7032], [-77.0602, 34.7032], [-77.0602, 34.7029]]),
    },
  ]
  it('reads tee and green front/middle/back', () => {
    const holes = parseOsm(elements)
    expect(holes).toHaveLength(1)
    expect(holes[0].tee).toEqual([-77.06, 34.70])
    expect(holes[0].green.front![1]).toBeLessThan(holes[0].green.back![1])
  })
  it('fills only holes that are not mapped yet', () => {
    const course = starHillCourse()
    course.nines[0].holes[1].tee = [0, 0]
    const { filled, course: next } = applyOsmHoles(course, parseOsm(elements))
    expect(filled).toBe(1)
    expect(next.nines[0].holes[0].tee).toEqual([-77.06, 34.70])
  })
})
