import { describe, expect, it } from 'vitest'
import { STAR_HILL_ID, starHillCourse } from '../data/starHill'
import type { Course } from '../domain/types'
import { backupNudge, NUDGE_AFTER_MS, userDataSignature } from '../state/backup'
import { defaults, sanitize } from '../state/data'
import { nineChoices } from '../state/round'

/** A saved course from before Sands was added, with two holes mapped. */
function oldSavedCourse(): Course {
  const c = starHillCourse()
  const nines = c.nines.slice(0, 2).map((n) => ({ ...n, holes: n.holes.map((h) => ({ ...h, green: {} })) }))
  nines[0].holes[0] = { ...nines[0].holes[0], tee: [-77.06, 34.7], green: { middle: [-77.059, 34.701] } }
  nines[1].holes[8] = { ...nines[1].holes[8], green: { front: [-77.05, 34.7], middle: [-77.0501, 34.7001] } }
  return { ...c, nines, updatedAt: 123 }
}

describe('Star Hill', () => {
  it('has Lakes, Pines and Sands, par 36 each', () => {
    const c = starHillCourse()
    expect(c.nines.map((n) => n.name)).toEqual(['Lakes', 'Pines', 'Sands'])
    for (const n of c.nines) {
      expect(n.holes).toHaveLength(9)
      expect(n.holes.reduce((s, h) => s + h.par, 0)).toBe(36)
    }
    const blue = (i: number) => c.nines[i].holes.reduce((s, h) => s + (h.yards?.Blue ?? 0), 0)
    expect([blue(0), blue(1), blue(2)]).toEqual([3381, 3270, 3244])
  })

  it('adds Sands to an old saved course without touching mapped holes', () => {
    const old = oldSavedCourse()
    const { data } = sanitize({ courses: [old] })
    const c = data.courses[0]
    expect(c.nines.map((n) => n.name)).toEqual(['Lakes', 'Pines', 'Sands'])
    expect(c.nines[0]).toEqual(old.nines[0])
    expect(c.nines[1]).toEqual(old.nines[1])
    expect(c.updatedAt).toBe(123)
    // Running it again (next app start) doesn't add a second Sands.
    expect(sanitize(data).data.courses[0].nines).toHaveLength(3)
  })

  it('leaves a reshaped or other course alone', () => {
    const renamed = { ...oldSavedCourse(), nines: oldSavedCourse().nines.slice(0, 1) }
    expect(sanitize({ courses: [renamed] }).data.courses[0].nines).toHaveLength(1)
    const other = { ...oldSavedCourse(), id: 'somewhere-else' }
    expect(sanitize({ courses: [other] }).data.courses[0].nines).toHaveLength(2)
    expect(other.id).not.toBe(STAR_HILL_ID)
  })

  it('keeps rounds and clubs from old data', () => {
    const round = { id: 'r1', courseId: STAR_HILL_ID, courseName: 'Star Hill', nineOrder: [0, 1], tee: 'White', startedAt: 1, finishedAt: 2, scores: [], current: 0 }
    const bag = [{ id: 'c1', name: '7 iron', carry: 162, enabled: true }]
    const { data } = sanitize({ courses: [oldSavedCourse()], rounds: [round], bag })
    expect(data.rounds).toHaveLength(1)
    expect(data.rounds[0].nineOrder).toEqual([0, 1])
    expect(data.bag).toEqual(bag)
  })
})

describe('nine choices', () => {
  it('offers every pair of nines both ways, then each nine', () => {
    const c = nineChoices(['Lakes', 'Pines', 'Sands'])
    expect(c.filter((x) => x.group === 18).map((x) => x.v)).toEqual(['0,1', '0,2', '1,0', '1,2', '2,0', '2,1'])
    expect(c.filter((x) => x.group === 9).map((x) => x.label)).toEqual(['Lakes only', 'Pines only', 'Sands only'])
  })
})

describe('backup reminder', () => {
  it('stays quiet with nothing of your own', () => {
    expect(backupNudge(defaults())).toBeUndefined()
  })
  it('asks once something is mapped, then waits a week after a backup', () => {
    const d = sanitize({ courses: [oldSavedCourse()] }).data
    expect(backupNudge(d)).toBe('never')
    const now = 1_000_000_000_000
    const saved = { ...d, settings: { ...d.settings, lastBackupAt: now, lastBackupSig: userDataSignature(d) } }
    expect(backupNudge(saved, now + 30 * NUDGE_AFTER_MS)).toBeUndefined()
    const changed = { ...saved, bag: saved.bag.map((c, i) => (i ? c : { ...c, carry: c.carry + 5 })) }
    expect(backupNudge(changed, now + 1000)).toBeUndefined()
    expect(backupNudge(changed, now + NUDGE_AFTER_MS + 1)).toBe('stale')
  })
  it('survives a reload', () => {
    const d = sanitize({ courses: [oldSavedCourse()], settings: { lastBackupAt: 5, lastBackupSig: 'abc' } }).data
    expect(d.settings.lastBackupAt).toBe(5)
    expect(d.settings.lastBackupSig).toBe('abc')
  })
})
