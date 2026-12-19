import { matchClub } from '../domain/learning'
import type { Club, LngLat, MissCounts, PastRound, Shot } from '../domain/types'

/**
 * Reads the account-data file 18Birdies gives you
 * (18birdies.com/download-account-data, "Request My Data").
 *
 * Only your golf is read: rounds, their stats, tracked shots and course
 * names. The file also holds your account, friends and chats; none of that
 * is read or kept. Everything happens on the phone.
 */

export interface Import18Result {
  history: PastRound[]
  shots: Shot[]
  /** Shots whose club isn't in your bag, by name. */
  unmatchedClubs: string[]
  /** Rounds that couldn't be read. */
  skipped: number
  firstAt?: number
  lastAt?: number
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

export class NotAn18BirdiesFile extends Error {
  constructor() {
    super("This doesn't look like an 18Birdies data file. It should be called 18Birdies_archive.json.")
  }
}

/** True when the file has the shape 18Birdies uses. */
export function is18BirdiesFile(json: unknown): boolean {
  const rounds = (json as { myData?: { activityData?: { rounds?: unknown } } } | null)?.myData?.activityData?.rounds
  return Array.isArray(rounds)
}

/** "WOOD 1" → Driver, "IRON 7" → 7 Iron, "WEDGE 56" → 56° Wedge, "WEDGE P" → PW. */
export function stickName(stick: unknown): string | undefined {
  if (!isObj(stick)) return undefined
  const type = str(stick.type)?.toUpperCase()
  const n = str(stick.number) ?? (num(stick.number) !== undefined ? String(stick.number) : '')
  switch (type) {
    case 'DRIVER':
      return 'Driver'
    case 'WOOD':
      return n === '1' || n === '' ? 'Driver' : `${n} Wood`
    case 'HYBRID':
      return n ? `${n} Hybrid` : 'Hybrid'
    case 'IRON':
      return `${n} Iron`
    case 'WEDGE': {
      const letter: Record<string, string> = { P: 'PW', G: 'GW', A: 'GW', U: 'GW', S: 'SW', L: 'LW' }
      if (letter[n.toUpperCase()]) return letter[n.toUpperCase()]
      return /^\d+$/.test(n) ? `${n}° Wedge` : 'Wedge'
    }
    case 'PUTTER':
      return 'Putter'
    default:
      return type ? `${type[0]}${type.slice(1).toLowerCase()} ${n}`.trim() : undefined
  }
}

function point(p: unknown): LngLat | undefined {
  if (!isObj(p)) return undefined
  const lat = num(p.latitude)
  const lng = num(p.longitude)
  if (lat === undefined || lng === undefined || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return undefined
  return [lng, lat]
}

function misses(stats: Obj, prefix: 'fairway' | 'gir'): MissCounts | undefined {
  const tracked = num(stats[`${prefix}HoleCount`]) ?? 0
  if (tracked <= 0) return undefined
  const get = (k: string) => Math.max(0, num(stats[k]) ?? 0)
  if (prefix === 'fairway') {
    const m = { hit: get('fairwayMiddles'), left: get('fairwayLefts'), right: get('fairwayRights'), short: get('fairwayShorts'), long: get('fairwayLongs') }
    // fairwayHoleCount counts every par 4 and 5, entered or not; count only
    // the tee shots that have a result.
    const entered = m.hit + m.left + m.right + m.short + m.long
    return entered > 0 ? { ...m, tracked: Math.min(entered, tracked) } : undefined
  }
  // A green missed with no chance (after a penalty, say) is still a miss, so
  // every hole counts here.
  return { hit: get('gir'), left: get('girLefts'), right: get('girRights'), short: get('girShorts'), long: get('girLongs'), tracked }
}

/** Timestamps in the file are milliseconds; accept seconds too. */
const ms = (t: number) => (t < 1e11 ? t * 1000 : t)

export function parse18Birdies(json: unknown, bag: Club[]): Import18Result {
  if (!is18BirdiesFile(json)) throw new NotAn18BirdiesFile()
  const my = (json as { myData: Obj }).myData
  const rounds = (my.activityData as { rounds: unknown[] }).rounds

  // Course names, by 18Birdies' club id.
  const courseNames = new Map<string, string>()
  const clubData = isObj(my.clubData) ? my.clubData : {}
  for (const list of [clubData.playedClubs, clubData.postedInClubs]) {
    if (!Array.isArray(list)) continue
    for (const c of list) if (isObj(c) && str(c.clubId) && str(c.name)) courseNames.set(c.clubId as string, (c.name as string).slice(0, 80))
  }

  const result: Import18Result = { history: [], shots: [], unmatchedClubs: [], skipped: 0 }
  const unmatched = new Set<string>()

  for (const r of rounds) {
    const id = isObj(r) ? str(r.id) : undefined
    const at = isObj(r) ? num(r.timestamp) : undefined
    const holes = isObj(r) && Array.isArray(r.holeStrokes) ? r.holeStrokes : undefined
    if (!isObj(r) || !id || at === undefined || !holes || (holes.length !== 9 && holes.length !== 18)) {
      result.skipped++
      continue
    }
    const holeStrokes = holes.map((h) => (num(h) && (h as number) > 0 && (h as number) < 20 ? (h as number) : null))
    const played = holeStrokes.filter((h) => h !== null).length
    const strokes = num(r.strokes) ?? holeStrokes.reduce<number>((a, h) => a + (h ?? 0), 0)
    const stats = isObj(r.stats) ? r.stats : {}
    const clubId = isObj(r.clubId) ? str(r.clubId.id) : str(r.clubId)
    const past: PastRound = {
      id: `18birdies:${id}`,
      source: '18birdies',
      at: ms(at),
      courseName: (clubId && courseNames.get(clubId)) || 'Unknown course',
      holeStrokes,
      strokes,
    }
    const toPar = num(r.score)
    if (toPar !== undefined) past.toPar = toPar
    const fairways = misses(stats, 'fairway')
    if (fairways) past.fairways = fairways
    const greens = misses(stats, 'gir')
    if (greens) past.greens = greens
    // 18Birdies doesn't say how many holes had putts entered (that count is
    // always 0), so a total under one putt a hole means putts stopped being
    // entered partway: leave those out rather than make putting look great.
    const putts = num(stats.putts)
    if (putts !== undefined && played > 0 && putts >= played) past.putts = putts
    const hcp = Number(str(r.roundHandicap))
    if (str(r.roundHandicap) && Number.isFinite(hcp)) past.handicap = hcp
    result.history.push(past)

    const entries = Array.isArray(r.shotEntries) ? r.shotEntries : []
    entries.forEach((s, i) => {
      if (!isObj(s)) return
      const name = stickName(s.stickTypeAndNumber)
      const from = point(s.startPoint)
      const to = point(s.endPoint)
      if (!name || !from || !to || name === 'Putter') return
      const club = matchClub(name, bag)
      if (!club) unmatched.add(name)
      const shot: Shot = {
        id: `18birdies:${id}:${i}`,
        source: '18birdies',
        at: ms(num(s.timestamp) ?? at),
        roundId: past.id,
        clubName: club?.name ?? name,
        from,
        to,
      }
      const hole = num(s.holeNumber)
      if (hole !== undefined) shot.hole = hole
      if (club) shot.clubId = club.id
      result.shots.push(shot)
    })
  }

  result.unmatchedClubs = [...unmatched].sort()
  const times = result.history.map((h) => h.at)
  if (times.length) {
    result.firstAt = Math.min(...times)
    result.lastAt = Math.max(...times)
  }
  return result
}

/** Adds what isn't already there; importing the same file twice adds nothing. */
export function mergeImport<T extends { history: PastRound[]; shots: Shot[] }>(
  data: T,
  imp: Import18Result,
): { data: T; rounds: number; shots: number } {
  const haveRounds = new Set(data.history.map((h) => h.id))
  const haveShots = new Set(data.shots.map((s) => s.id))
  const rounds = imp.history.filter((h) => !haveRounds.has(h.id))
  const shots = imp.shots.filter((s) => !haveShots.has(s.id))
  return {
    data: { ...data, history: [...data.history, ...rounds].sort((a, b) => b.at - a.at), shots: [...data.shots, ...shots] },
    rounds: rounds.length,
    shots: shots.length,
  }
}
