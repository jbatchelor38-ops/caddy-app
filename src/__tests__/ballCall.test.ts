import { describe, expect, it } from 'vitest'
import type { ShotPlan } from '../domain/strategy'
import type { LiveHole } from '../state/askLive'
import { ballCall } from '../ui/ballCall'

// Made-up numbers only.
const live = (over: Partial<LiveHole> = {}): LiveHole => ({
  hole: 1, name: 'Oaks 1', par: 4, onTee: false, order: [], roundId: 'r', holes: [], scores: [], target: false,
  to: { front: 140, middle: 152, back: 164 }, playsLike: 160, options: [], hazards: [], clubs: [], ifLie: () => ({}),
  call: { play: 'hit your 7 Iron', club: '7 Iron', why: 'Your 7 Iron carries 155 yd. More to read.', approach: true, putt: false }, ...over,
})
const plan = { kind: 'approach', shift: 6, reasons: ['your 7 Iron misses left'], club: '7 Iron', yards: 155, exact: true, warning: 'Water is short.' } as unknown as ShotPlan
const o = { units: 'yards', spot: 'middle' } as const

describe('what the caddy says at your ball', () => {
  it('says the distance first, then the shot, then the aim and the trouble', () => {
    expect(ballCall(live(), { ...o, plan, kind: 'full', after: 'Commit.' })).toBe('152 yd to the middle, plays like 160 yd. Hit your 7 Iron. Aim 6 yd right of the middle: your 7 Iron misses left. Water is short. Commit.')
  })
  it('leaves out where a drive lands', () => {
    const tee = { ...plan, kind: 'tee', warning: undefined, leaves: 150 } as unknown as ShotPlan
    expect(ballCall(live(), { ...o, plan: tee, kind: 'driver' })).not.toMatch(/lands/)
  })
  it('gives the first reason when there is no plan, and none by the green', () => {
    expect(ballCall(live(), { ...o, kind: 'full' })).toMatch(/Hit your 7 Iron\. Your 7 Iron carries 155 yd\.$/)
    expect(ballCall(live(), { ...o, kind: 'pitch' })).toMatch(/Hit your 7 Iron\.$/)
  })
  it('is only the distance and the club with Just the Club on', () => {
    expect(ballCall(live(), { ...o, plan, brief: true, after: 'Commit.' })).toBe('152 yd to the middle, plays like 160 yd. Hit your 7 Iron.')
  })
  it('measures to your own target, or the one edge that is mapped', () => {
    expect(ballCall(live({ target: true, to: { middle: 152, target: 90 }, playsLike: undefined }), o)).toMatch(/^90 yd to your target\./)
    expect(ballCall(live({ to: { front: 140 }, playsLike: undefined }), { ...o, spot: 'front' })).toMatch(/^140 yd to the front\./)
  })
  it('gives nothing but the measured distance in Tournament Mode, whatever it is handed', () => {
    expect(ballCall(live({ tournament: true }), { ...o, plan, kind: 'full', after: 'Commit.' })).toBe('152 yd to the middle.')
  })
  it('says nothing when it can\u2019t be sure, and the distance when there is no club', () => {
    expect(ballCall(live({ blocked: 'Waiting for GPS.' }), o)).toBe('')
    expect(ballCall(live({ call: undefined }), o)).toBe('152 yd to the middle, plays like 160 yd.')
  })
})
