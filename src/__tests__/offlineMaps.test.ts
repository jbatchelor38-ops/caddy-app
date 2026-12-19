import { describe, expect, it } from 'vitest'
import { starHillCourse } from '../data/starHill'
import { courseBounds, tileUrls, USGS_TILE } from '../platform/offlineMaps'

describe('saving a course for no signal', () => {
  it('covers about 1.5 km around the clubhouse when nothing is mapped', () => {
    const c = starHillCourse()
    const [w, s, e, n] = courseBounds(c)
    expect(w).toBeLessThan(c.center[0])
    expect(e).toBeGreaterThan(c.center[0])
    expect(s).toBeLessThan(c.center[1])
    expect(n).toBeGreaterThan(c.center[1])
    expect(e - w).toBeCloseTo(0.016, 5)
  })

  it('lists a modest number of public-domain tiles', () => {
    const urls = tileUrls(courseBounds(starHillCourse()))
    expect(urls.length).toBeGreaterThan(10)
    expect(urls.length).toBeLessThan(400)
    expect(new Set(urls).size).toBe(urls.length)
    for (const u of urls) expect(u.startsWith(USGS_TILE.split('{')[0])).toBe(true)
  })
})
