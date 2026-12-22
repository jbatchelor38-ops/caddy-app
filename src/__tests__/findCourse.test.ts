import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { courseName, findCourse, nearbyBox, nearbyCourses, notACourse, regionBox } from '../data/findCourse'
import { overpass } from '../data/osm'
import { roughPosition } from '../platform/location'
import type { LngLat } from '../domain/types'
import { courseHere, guessCourse, maybeCourse, mergeCourses, newCourse, sameCourse } from '../state/courseLibrary'

// Made-up answers, shaped like the real services'.
const HOME: LngLat = [-77.06, 34.7]
const place = (name: string, lat: number, lon: number, category: string, type: string, where = 'Test County, North Carolina, United States') => ({ name, lat: String(lat), lon: String(lon), category, type, display_name: `${name}, ${where}` })
const course = (name: string, lat: number, lon: number, where?: string) => place(name, lat, lon, 'leisure', 'golf_course', where)
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 })
const page = (status: number) => new Response('<html>busy</html>', { status })

type Answer = () => Response | Promise<Response>
let asked: { url: URL; init: RequestInit }[]
/** Fakes both services: Overpass, and the place search by its words. */
const serve = (over: Answer, places: Record<string, Answer | unknown[]>) => {
  vi.stubGlobal('fetch', async (u: string, init: RequestInit) => {
    const url = new URL(u)
    asked.push({ url, init })
    if (!url.host.startsWith('nominatim')) return over()
    const a = places[url.searchParams.get('q')!] ?? []
    return typeof a === 'function' ? a() : json(a)
  })
}
const run = async <T,>(p: Promise<T>): Promise<T> => {
  p.catch(() => {})
  await vi.advanceTimersByTimeAsync(120_000)
  return p
}
beforeEach(() => {
  asked = []
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const el = (name: string, lat: number, lon: number) => ({ type: 'way', id: lat, tags: { name, leisure: 'golf_course' }, center: { lat, lon } })
const AREA = '[leisure=golf_course]'

describe('courses near a spot', () => {
  it('uses the full list when it answers, and asks nothing else', async () => {
    serve(() => json({ elements: [el('B', 34.9, -77), el('A', 34.71, -77.06)] }), {})
    expect((await run(nearbyCourses(HOME))).map((p) => p.name)).toEqual(['A', 'B'])
    expect(asked).toHaveLength(1)
    // The servers want to know which site is asking.
    expect(asked[0].init.referrerPolicy).toBe('origin')
  })

  it.each([
    ['a web page instead of data', () => page(200)],
    ['a busy error', () => page(504)],
    ['a note that it gave up', () => json({ elements: [], remark: 'runtime error: Query timed out' })],
    ['no connection', () => Promise.reject(new TypeError('Load failed'))],
    ['no answer at all', () => new Promise<Response>(() => {})],
  ])('falls back to the place search after %s', async (_, over) => {
    serve(over, { [AREA]: [course('Far', 35.9, -77), course('B', 34.9, -77), course('A', 34.71, -77.06), place('Pro Shop', 34.7, -77, 'shop', 'golf')] })
    expect((await run(nearbyCourses(HOME))).map((p) => p.name)).toEqual(['A', 'B'])
    const q = asked.find((a) => a.url.host.startsWith('nominatim'))!.url.searchParams
    expect(q.get('bounded')).toBe('1')
    expect(q.get('viewbox')).toBe(nearbyBox(HOME))
  })

  it('says what to do when nothing answers, never the raw error', async () => {
    serve(() => page(200), { [AREA]: () => page(503) })
    await expect(run(nearbyCourses(HOME))).rejects.toThrow("OpenStreetMap's servers are busy right now. Try again in a minute.")
    serve(() => Promise.reject(new TypeError('Load failed')), { [AREA]: () => Promise.reject(new TypeError('Load failed')) })
    await expect(run(nearbyCourses(HOME))).rejects.toThrow("Couldn't reach OpenStreetMap. Check your signal and try again.")
    serve(() => page(200), {})
    await expect(run(overpass('x'))).rejects.toThrow(/^OpenStreetMap's servers are busy right now\. Try again in a minute\.$/)
  })

  it('believes an empty full list, not an empty place search', async () => {
    serve(() => json({ elements: [] }), {})
    expect(await run(nearbyCourses(HOME))).toEqual([])
    serve(() => page(504), {})
    await expect(run(nearbyCourses(HOME))).rejects.toThrow('busy')
  })

  it('sends only a rounded spot', () => {
    expect(nearbyBox([-77.123456, 34.698765])).toBe('-77.56,35.06,-76.68,34.34')
    expect(regionBox([-77.123456, 34.698765])).toBe('-81,39,-73,31')
  })
})

describe('search by name or town', () => {
  it('lists the courses around a town', async () => {
    serve(() => json({ elements: [el('Dunes Links', 34.8, -77.1), el('Harbor Links', 34.7, -77.12)] }), { Millport: [place('Millport', 34.69, -77.12, 'boundary', 'administrative')] })
    const got = await run(findCourse('Millport', HOME))
    expect(got.town?.name).toBe('Millport')
    expect(got.places.map((p) => p.name)).toEqual(['Harbor Links', 'Dunes Links'])
  })

  it('picks the nearest town, unless you say which', async () => {
    const towns = [place('Millport', 32.4, -80.7, 'place', 'town'), place('Millport', 34.72, -76.66, 'place', 'town')]
    serve(() => json({ elements: [el('X', 34.7, -77)] }), { Millport: towns, 'Millport, SC': towns })
    expect((await run(findCourse('Millport', HOME))).town?.center).toEqual([-76.66, 34.72])
    expect((await run(findCourse('Millport, SC', HOME))).town?.center).toEqual([-80.7, 32.4])
  })

  it('leaves out other places once a course came up, and puts the nearest one first', async () => {
    serve(() => page(504), {
      'Millport club': [
        course('Millport Golf / Bowls Club', -37.4, 143.4, 'Victoria, Australia'),
        place('Millport Gliding Club Hangar', -37.7, 144.3, 'building', 'hangar'),
        course('Millport Golf Club', 52.1, -9.6, 'County Kerry, Ireland'),
        course('The Millport Club', 34.76, -76.6),
      ],
    })
    const got = await run(findCourse('Millport club', HOME))
    expect(got.places.map((p) => p.name)).toEqual(['The Millport Club', 'Millport Golf Club', 'Millport Golf / Bowls Club'])
    expect(asked).toHaveLength(1)
  })

  it('follows where you are, and still finds a course far away by name', async () => {
    const AWAY: LngLat = [-77.9, 40.8]
    const both = [course('Pinecrest Golf Club', 34.75, -77.1), course('Pinecrest Golf Course', 40.9, -77.7, 'Sample County, Pennsylvania')]
    serve(() => page(504), { Pinecrest: both, 'Harbor Links': [course('Harbor Links', 34.7, -77.12)] })
    expect((await run(findCourse('Pinecrest', AWAY))).places.map((p) => p.name)).toEqual(['Pinecrest Golf Course', 'Pinecrest Golf Club'])
    expect((await run(findCourse('Pinecrest', HOME))).places.map((p) => p.name)).toEqual(['Pinecrest Golf Club', 'Pinecrest Golf Course'])
    expect((await run(findCourse('Harbor Links', AWAY))).places.map((p) => p.name)).toEqual(['Harbor Links'])
    // Only the rough area is sent, and it isn't a limit.
    expect(asked[0].url.searchParams.get('viewbox')).toBe('-82,45,-74,37')
    expect(asked[0].url.searchParams.get('bounded')).toBeNull()
  })

  it('looks around the town when the only courses by that name are far away', async () => {
    serve(() => json({ elements: [el('North River Links', 34.76, -76.6)] }), {
      'Millport club': [course('Millport Golf Club', 52.1, -9.6, 'County Kerry, Ireland')],
      Millport: [place('Millport', 34.72, -76.66, 'place', 'town')],
    })
    const got = await run(findCourse('Millport club', HOME))
    expect(got.places.map((p) => p.name)).toEqual(['North River Links', 'Millport Golf Club'])
  })

  it('still offers other places when no course came up, and keeps a second between searches', async () => {
    const at: number[] = []
    serve(() => page(504), { 'Hidden Hollow': () => { at.push(Date.now()); return json([place('Hidden Hollow', 35, -77, 'highway', 'residential')]) }, 'Hidden Hollow golf': () => { at.push(Date.now()); return json([]) } })
    const got = await run(findCourse('Hidden Hollow', HOME))
    expect(got.places.map((p) => [p.name, p.golf])).toEqual([['Hidden Hollow', false]])
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(1000)
  })
})

describe('a name alone never links a course', () => {
  const mine = newCourse([], { name: 'Millport Club', nines: 2 })
  it('asks instead of matching a course that has no place yet', () => {
    expect(mine.unplaced).toBe(true)
    expect(sameCourse([mine], 'Millport Golf Club', [-9.6, 52.1])).toBeUndefined()
    expect(maybeCourse([mine], 'Millport Golf Club')).toBe(mine)
    expect(maybeCourse([{ ...mine, unplaced: undefined }], 'Millport Golf Club')).toBeUndefined()
  })
  it('puts a shared map on an unplaced course only when the full name is the same', () => {
    const file = (name: string) => {
      const c = { ...newCourse([], { name, nines: 2, center: [-76.6, 34.76] as LngLat }), id: 'theirs' }
      c.nines[0].holes[0] = { number: 1, par: 4, tee: [-76.6, 34.76], green: { middle: [-76.6, 34.763] } }
      return c
    }
    expect(mergeCourses([mine], [file('Millport Club')]).courses).toHaveLength(1)
    expect(mergeCourses([mine], [file('Millport Golf Club')]).courses).toHaveLength(2)
  })
})

describe('where a search starts from', () => {
  type Ok = (p: { coords: { longitude: number; latitude: number } }) => void
  const gps = (fn: (ok: Ok, fail: () => void) => void) => vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: fn } })
  it('is the phone, or nothing when location is off or never answers', async () => {
    gps((ok) => ok({ coords: { longitude: -77.9, latitude: 40.8 } }))
    expect(await run(roughPosition())).toEqual([-77.9, 40.8])
    gps((_, fail) => fail())
    expect(await run(roughPosition())).toBeUndefined()
    gps(() => {})
    expect(await run(roughPosition())).toBeUndefined()
    vi.stubGlobal('navigator', {})
    expect(await run(roughPosition())).toBeUndefined()
  })
})

describe('courses the map has no name for', () => {
  const street = (road: string, lat: number, lon: number, extra: object = {}) => ({
    name: '', lat: String(lat), lon: String(lon), category: 'leisure', type: 'golf_course',
    display_name: `${road}, North Side, Millport, Test County, North Carolina, 00000, United States`, address: { road, town: 'Millport' }, ...extra,
  })
  it('are never called by their street', async () => {
    serve(() => page(504), { [AREA]: [street('Fairway Lane', 34.71, -77.06), course('Harbor Links', 34.8, -77.1)] })
    const [a, b] = await run(nearbyCourses(HOME))
    expect(a).toMatchObject({ name: 'Unnamed course on Fairway Lane', unnamed: true, where: 'North Side, Millport, Test County, North Carolina' })
    expect(b.unnamed).toBeUndefined()
    // An address that starts with a house number.
    serve(() => page(504), { [AREA]: [{ ...street('Fairway Lane', 34.71, -77.06), display_name: '300, Fairway Lane, Millport, United States', address: { house_number: '300', road: 'Fairway Lane' } }] })
    expect((await run(nearbyCourses(HOME)))[0]).toMatchObject({ name: 'Unnamed course on Fairway Lane', where: 'Millport' })
  })
  it('use another name the map does have', async () => {
    serve(() => page(504), { [AREA]: [street('Fairway Lane', 34.71, -77.06, { namedetails: { alt_name: 'The Millport Club;Old Links' }, extratags: { holes: '18' } })] })
    const [a] = await run(nearbyCourses(HOME))
    expect(a).toMatchObject({ name: 'The Millport Club', holes: 18 })
    expect(a.unnamed).toBeUndefined()
    expect(courseName({ operator: 'Millport Golf LLC' })).toBe('Millport Golf LLC')
    expect(courseName({ operator: 'Town of Millport' })).toBeUndefined()
  })
  it('stay in the full list, with their street looked up', async () => {
    const bare = { type: 'way', id: 1, tags: { leisure: 'golf_course' }, center: { lat: 34.711, lon: -77.061 } }
    serve(() => json({ elements: [bare, el('B', 34.9, -77)] }), { [AREA]: [street('Fairway Lane', 34.71, -77.06)] })
    expect((await run(nearbyCourses(HOME))).map((p) => p.name)).toEqual(['Unnamed course on Fairway Lane', 'B'])
    serve(() => json({ elements: [bare] }), { [AREA]: () => page(503) })
    expect((await run(nearbyCourses(HOME))).map((p) => p.name)).toEqual(['Unnamed course'])
  })
  it('leave out mini golf and driving ranges, not real courses', async () => {
    expect(notACourse({ sport: 'miniature_golf' })).toBe(true)
    expect(notACourse({ golf: 'driving_range' })).toBe(true)
    expect(notACourse({}, 'Pirate Mini Golf')).toBe(true)
    expect(notACourse({ sport: 'golf' }, 'Millport Golf Club')).toBe(false)
    expect(notACourse({ sport: 'golf;disc_golf' }, 'Millport Golf Club')).toBe(false)
    serve(() => json({ elements: [{ ...el('Putters', 34.7, -77.05), tags: { name: 'Putters', leisure: 'golf_course', sport: 'miniature_golf' } }, el('B', 34.9, -77)] }), {})
    expect((await run(nearbyCourses(HOME))).map((p) => p.name)).toEqual(['B'])
  })
  it('say when the words were tried as a town', async () => {
    serve(() => page(504), { Millport: [place('Millport', 34.72, -76.66, 'place', 'town')], [AREA]: [street('Fairway Lane', 34.76, -76.6)] })
    expect((await run(findCourse('Millport club', HOME))).guessed).toBe(true)
    expect((await run(findCourse('Millport', HOME))).guessed).toBeUndefined()
  })
  it('may be one of yours: by the search, or the town, but only to ask', () => {
    const mine = newCourse([], { name: 'The Millport Club', nines: 2 })
    const other = newCourse([mine], { name: 'Pinecrest', nines: 2 })
    expect(guessCourse([other, mine], 'Somewhere', 'Millport club')).toBe(mine)
    expect(guessCourse([other, mine], 'North Side, Millport, Test County')).toBe(mine)
    expect(guessCourse([other, mine], 'Elsewhere, Test County')).toBeUndefined()
    const placed = newCourse([], { name: 'Millport Club', nines: 2, center: [-76.6, 34.76] })
    expect(courseHere([mine, placed], [-76.6, 34.761])).toBe(placed)
    expect(courseHere([placed], [-76.6, 34.78])).toBeUndefined()
  })
})
