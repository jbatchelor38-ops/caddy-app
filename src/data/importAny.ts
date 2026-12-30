import type { Club, MissCounts, PastRound } from '../domain/types'
import { BACKUP_APP, COURSES_APP } from '../state/backup'
import { is18BirdiesFile, MAX_IMPORT_ROUNDS, parse18Birdies } from './import18birdies'
import type { Import18Result } from './import18birdies'

/**
 * Finds golf rounds in any .json file, whatever app or script wrote it.
 *
 * There is no standard for these files, so this looks for what every round
 * has: a date, and either strokes on 9 or 18 holes or a total. Names of
 * fields are compared without case, spaces or punctuation. What isn't clearly
 * a round is left alone, nothing is filled in by guessing, and the person sees
 * what was found before any of it is saved. All of it happens on the phone.
 */

export interface FoundRounds extends Import18Result {
  from: '18birdies' | 'file'
  /** Whose rounds these are, when the file names more than one golfer. */
  players: string[]
  /** The golfer on each round, by round id. */
  playerOf: Record<string, string>
  /** Rounds with a total but no hole count, taken as 18 holes. */
  assumed18: number
  /** Dates like 3/4/2026, where nothing in the file says which part is the month. */
  monthFirst: boolean
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '')
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const num = (v: unknown): number | undefined => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v === 'string' && /^\s*[+-]?\d+(\.\d+)?\s*$/.test(v)) return Number(v)
  return undefined
}
const whole = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = num(v)
  return n !== undefined && Number.isInteger(n) && n >= lo && n <= hi ? n : undefined
}

// Field names, best first, as `norm` leaves them.
const DATE = ['dateplayed', 'playeddate', 'playedat', 'playedon', 'rounddate', 'dateofround', 'dateofplay', 'starttime', 'startdate', 'startedat', 'teetime', 'date', 'datetime', 'timestamp', 'played', 'day', 'formattedstarttime', 'time', 'start', 'endtime', 'postedat', 'createdat']
const HOLES = ['holestrokes', 'holescores', 'holebyhole', 'scorebyhole', 'scoresbyhole', 'strokesbyhole', 'strokesperhole', 'scoresperhole', 'grossbyhole', 'holedetails', 'holeresults', 'holestats', 'holes', 'scores', 'strokes', 'gross', 'grossscores', 'scorecard', 'score']
const TOTAL = ['totalstrokes', 'totalscore', 'grossscore', 'totalgross', 'grosstotal', 'gross', 'strokes', 'finalscore', 'roundscore', 'adjustedgrossscore', 'adjustedgross', 'ags', 'score', 'total', 'shots']
const TO_PAR = ['topar', 'scoretopar', 'relativetopar', 'overpar', 'overunder', 'plusminus', 'vspar', 'scorerelativetopar', 'scorewithouthandicap', 'topartotal']
const PAR = ['coursepar', 'roundpar', 'totalpar', 'partotal', 'par']
const COUNT = ['holesplayed', 'numberofholes', 'numholes', 'numberofplayedholes', 'holescompleted', 'holecount', 'noofholes', 'holes']
const PUTTS = ['totalputts', 'putts', 'puttstotal', 'numberofputts', 'numputts']
const COURSE = ['coursename', 'golfcoursename', 'golfcourse', 'course', 'courseplayed', 'golfclub', 'clubname', 'facilityname', 'facility', 'club', 'venue', 'location']
const DIFFERENTIAL = ['differential', 'scoredifferential', 'handicapdifferential', 'differentialscore']
const PLAYER = ['playername', 'golfername', 'golfer', 'player', 'fullname', 'displayname', 'username']
const HOLE_NO = ['number', 'holenumber', 'hole', 'holeno', 'holenum', 'no', 'index']
const HOLE_SCORE = ['strokes', 'score', 'gross', 'grossscore', 'holescore', 'rawscore', 'shots', 'totalstrokes', 'adjustedgrossscore', 'total', 'result']
const FAIRWAY = ['fairwayhit', 'fairway', 'fairwayshotoutcome', 'fir', 'hitfairway', 'fairwayresult', 'fairwayinregulation', 'teeshot']
const GREEN = ['gir', 'greeninregulation', 'greenhit', 'greeninreg', 'hitgreen', 'greenresult']
/** Words only a golf record uses, so a quiz score or a gym log isn't taken for a round. */
const GOLF = new Set(['par', 'coursepar', 'roundpar', 'putts', 'totalputts', 'gir', 'girs', 'fir', 'fairways', 'fairwayshit', 'greensinregulation', 'tee', 'tees', 'teename', 'teebox', 'slope', 'sloperating', 'courserating', 'slopeofcourse', 'differential', 'scoredifferential', 'handicap', 'handicapindex', 'adjustedgrossscore', 'grossscore', 'topar', 'strokes', 'golfcourse', 'coursename'])
/** Lists of several golfers in one round. */
const GROUP = /player|golfer|participant|scorecard|^scores$|group/

const MAX_NODES = 2_000_000
const MAX_DEPTH = 30

/** An object's fields under their tidied names; the first spelling wins. */
function fields(o: Obj): Map<string, unknown> {
  const out = new Map<string, unknown>()
  for (const k of Object.keys(o)) {
    const n = norm(k)
    if (!out.has(n)) out.set(n, o[k])
  }
  return out
}

function first<T>(f: Map<string, unknown>, names: string[], read: (v: unknown) => T | undefined): T | undefined {
  for (const n of names) {
    if (!f.has(n)) continue
    const v = read(f.get(n))
    if (v !== undefined) return v
  }
  return undefined
}

// ---- Dates

const plausible = (t: number) => t > Date.UTC(1980, 0, 1) && t < Date.now() + 86_400_000
const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:\D.*)?$/

interface DateRule {
  dayFirst: boolean
  /** Set when a date was read that could have gone either way. */
  unsure: boolean
}

const localNoon = (y: number, m: number, d: number) => {
  const t = new Date(y, m - 1, d, 12)
  return t.getMonth() === m - 1 && t.getDate() === d ? t.getTime() : undefined
}

function readDate(v: unknown, rule: DateRule): number | undefined {
  let t: number | undefined
  if (typeof v === 'number' || (typeof v === 'string' && /^\d{10}(\d{3})?$/.test(v.trim()))) {
    const n = Number(v)
    // Seconds or milliseconds; anything smaller is a count, not a date.
    t = n > 1e11 ? n : n > 3e8 && n < 1e10 ? n * 1000 : undefined
  } else if (typeof v === 'string' && v.length <= 60) {
    const s = v.trim()
    const day = s.match(/^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})(?:[T ]00:00(?::00(?:\.0+)?)?(?:Z|\+00:?00)?)?$/)
    const slashed = s.match(SLASHED)
    if (day) t = localNoon(Number(day[1]), Number(day[2]), Number(day[3])) // A day with no time: keep it that day everywhere.
    else if (slashed) {
      const [a, b] = [Number(slashed[1]), Number(slashed[2])]
      const y = Number(slashed[3]) + (slashed[3].length === 2 ? 2000 : 0)
      t = rule.dayFirst ? localNoon(y, b, a) : localNoon(y, a, b)
      if (a <= 12 && b <= 12 && a !== b) rule.unsure = true
    } else if (/\d{4}/.test(s) && /[-/:,\s]/.test(s)) {
      const p = Date.parse(s)
      t = Number.isFinite(p) ? p : undefined
    }
  } else if (isObj(v)) {
    // { year, month, day } or a wrapped date, such as MongoDB's { $date }.
    const f = fields(v)
    const [y, m, d] = [whole(f.get('year'), 1980, 2100), whole(f.get('month'), 1, 12), whole(f.get('day'), 1, 31)]
    if (y && m && d) t = localNoon(y, m, d)
    else {
      const inner = f.get('date') ?? f.get('seconds') ?? f.get('iso')
      if (inner !== undefined && !isObj(inner)) return readDate(inner, rule)
    }
  }
  return t !== undefined && plausible(t) ? t : undefined
}

// ---- Holes

interface Card {
  strokes: (number | null)[]
  pars?: (number | null)[]
  putts?: (number | null)[]
  fairways?: unknown[]
  greens?: unknown[]
}

/** Nine or eighteen: how many holes a card with these hole numbers has. */
const cardSize = (n: number, said?: number): 9 | 18 => (said === 9 || said === 18 ? (n > said ? 18 : said) : n <= 9 ? 9 : 18)

const holeValue = (v: unknown): number | null | undefined => {
  if (v === null || v === undefined || v === '' || v === '-' || v === 'X' || v === 'x') return null
  const n = num(v)
  if (n === undefined || !Number.isInteger(n) || n < -4 || n > 25) return undefined
  return n
}

/** Strokes in a list of numbers. Scores against par need the pars to be turned into strokes. */
function strokesFrom(raw: (number | null)[], pars?: (number | null)[]): (number | null)[] | undefined {
  const seen = raw.filter((x): x is number => x !== null && x !== 0)
  const against = seen.some((x) => x < 0) || (seen.length > 0 && seen.reduce((a, b) => a + b, 0) / seen.length < 2.5)
  if (against || !seen.length) {
    if (!against || !pars || raw.some((x, i) => x !== null && !pars[i])) return undefined
    const out = raw.map((x, i) => (x === null ? null : (pars[i] as number) + x))
    return out.every((x) => x === null || (x >= 1 && x < 20)) ? out : undefined
  }
  if (seen.some((x) => x >= 20)) return undefined
  return raw.map((x) => x || null)
}

const parList = (v: unknown): (number | null)[] | undefined => {
  const list = typeof v === 'string' && /^[3-6]{9}([3-6]{9})?$/.test(v) ? [...v].map(Number) : Array.isArray(v) ? v.map((x) => (isObj(x) ? fields(x).get('par') : x)) : undefined
  if (!list || (list.length !== 9 && list.length !== 18)) return undefined
  const out = list.map((x) => whole(x, 3, 7) ?? null)
  return out.every((x) => x !== null) ? out : undefined
}

function numbersCard(v: unknown[], pars?: (number | null)[]): Card | undefined {
  // Some cards add Out, In and Total to the holes; a list of any other length isn't a card.
  if (v.length !== 9 && v.length !== 18) return undefined
  const raw = v.map(holeValue)
  if (raw.some((x) => x === undefined)) return undefined
  const usePars = pars?.length === v.length ? pars : undefined
  const strokes = strokesFrom(raw as (number | null)[], usePars)
  return strokes && { strokes, pars: usePars }
}

function objectsCard(list: Obj[], said: number | undefined, pars?: (number | null)[]): Card | undefined {
  if (!list.length || list.length > 18) return undefined
  const rows = list.map(fields)
  if (!rows.some((f) => HOLE_SCORE.some((k) => f.has(k)))) return undefined
  const numbers = rows.map((f) => first(f, HOLE_NO, (v) => whole(v, 0, 18)))
  const numbered = numbers.every((n) => n !== undefined) && new Set(numbers).size === numbers.length
  // Holes counted from 0, or not numbered at all, go in the order they're in.
  const from0 = numbered && numbers.includes(0)
  let at = numbered ? numbers.map((n) => (n as number) - (from0 ? 0 : 1)) : rows.map((_, i) => i)
  if (Math.max(...at) > 17) return undefined
  // Only the back nine: a nine-hole card.
  if (at.length <= 9 && at.every((i) => i >= 9) && said !== 18) at = at.map((i) => i - 9)
  const size = cardSize(Math.max(...at) + 1, said)
  const put = <T>(read: (f: Map<string, unknown>) => T | undefined): (T | null)[] => {
    const out: (T | null)[] = Array<T | null>(size).fill(null)
    rows.forEach((f, i) => { out[at[i]] = read(f) ?? null })
    return out
  }
  const own = put((f) => first(f, ['par', 'holepar'], (v) => whole(v, 3, 7)))
  const usePars = own.some((p) => p) ? own : pars?.length === size ? pars : undefined
  let bad = false
  const raw = put((f) =>
    first(f, HOLE_SCORE, (v) => {
      const n = holeValue(Array.isArray(v) ? v.length : v)
      return n ?? undefined
    }),
  )
  if (raw.every((x) => x === null)) bad = true
  const strokes = bad ? undefined : strokesFrom(raw, usePars)
  if (!strokes) return undefined
  return {
    strokes,
    pars: usePars,
    putts: put((f) => first(f, PUTTS, (v) => whole(Array.isArray(v) ? v.length : v, 0, 12))),
    fairways: put((f) => first(f, FAIRWAY, (v) => (v === null ? undefined : v))),
    greens: put((f) => first(f, GREEN, (v) => (v === null ? undefined : v))),
  }
}

/** The holes on a round, however the file lays them out. */
function readCard(f: Map<string, unknown>, said: number | undefined, pars?: (number | null)[]): Card | undefined {
  const ownPars = first(f, ['holepars', 'pars', 'parbyhole', 'parsbyhole', 'par'], parList) ?? pars
  for (const k of HOLES) {
    const v = f.get(k)
    if (Array.isArray(v) && v.length) {
      const card = v.every(isObj) ? objectsCard(v as Obj[], said, ownPars) : numbersCard(v, ownPars)
      if (card) return card
    } else if (isObj(v)) {
      // { "1": 5, "2": 4 } or { "hole1": 5 } or { front: [...], back: [...] }
      const card = keyedCard(fields(v), said, ownPars) ?? twoNines(fields(v), ownPars)
      if (card) return card
    }
  }
  return keyedCard(f, said, ownPars, true) ?? twoNines(f, ownPars)
}

function keyedCard(f: Map<string, unknown>, said: number | undefined, pars?: (number | null)[], named = false): Card | undefined {
  const list: Obj[] = []
  for (const [k, v] of f) {
    const m = k.match(named ? /^(?:h|hole)(\d{1,2})(?:score|strokes)?$/ : /^(?:h|hole)?(\d{1,2})(?:score|strokes)?$/)
    if (!m) continue
    const n = Number(m[1])
    if (n < 1 || n > 18) return undefined
    list.push(isObj(v) ? { ...v, number: n } : { number: n, strokes: v })
  }
  return list.length >= 7 ? objectsCard(list, said, pars) : undefined
}

function twoNines(f: Map<string, unknown>, pars?: (number | null)[]): Card | undefined {
  const front = first(f, ['front', 'front9', 'frontnine', 'out'], (v) => (Array.isArray(v) && v.length === 9 ? v : undefined))
  const back = first(f, ['back', 'back9', 'backnine', 'in'], (v) => (Array.isArray(v) && v.length === 9 ? v : undefined))
  const all = [...(front ?? []), ...(back ?? [])]
  if (!all.length) return undefined
  return all.every(isObj) ? objectsCard((all as Obj[]).map((o, i) => ({ ...o, number: i + 1 })), all.length, pars) : numbersCard(all, pars)
}

// ---- Fairways and greens

type Way = 'hit' | 'left' | 'right' | 'short' | 'long' | 'miss'
function way(v: unknown): Way | undefined {
  if (typeof v === 'boolean') return v ? 'hit' : 'miss'
  if (v === 1 || v === 0) return v ? 'hit' : 'miss'
  const s = text(v) && norm(v as string)
  if (!s) return undefined
  if (['hit', 'yes', 'y', 'true', 'center', 'centre', 'middle', 'fairway', 'green', 'gir'].includes(s)) return 'hit'
  if (['no', 'n', 'false', 'miss', 'missed'].includes(s)) return 'miss'
  return (['left', 'right', 'short', 'long'] as const).find((w) => s === w || s === `miss${w}` || s === `missed${w}`)
}

function count(ways: (Way | undefined)[]): MissCounts | undefined {
  const m: MissCounts = { hit: 0, left: 0, right: 0, short: 0, long: 0, tracked: 0 }
  for (const w of ways) {
    if (!w) continue
    m.tracked++
    if (w !== 'miss') m[w]++
  }
  return m.tracked ? m : undefined
}

/** "7/14", or a hit count beside how many there were (or `usual`, when the card says). */
function hitOf(f: Map<string, unknown>, hits: string[], chances: string[], holes: number, usual?: number): MissCounts | undefined {
  const both = first(f, [...hits, ...chances], (v) => (text(v) ?? '').match(/^(\d{1,2})\s*(?:\/|of)\s*(\d{1,2})$/) ?? undefined)
  const hit = both ? Number(both[1]) : first(f, hits, (v) => whole(v, 0, 18))
  const tracked = both ? Number(both[2]) : (first(f, chances, (v) => whole(v, 1, 18)) ?? usual)
  if (hit === undefined || tracked === undefined || tracked < 1 || hit > tracked || tracked > holes) return undefined
  return { hit, left: 0, right: 0, short: 0, long: 0, tracked }
}

// ---- Rounds

/** 53-bit string hash (cyrb53): the same round in the file twice, or imported twice, gets the same id. */
function hash(s: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

interface CourseInfo {
  name?: string
  pars?: (number | null)[]
}

interface Around {
  at?: number
  course?: CourseInfo
  /** A list of golfers sharing the round above. */
  shared: boolean
}

interface Found {
  round: PastRound
  player?: string
  assumed18: boolean
}

/** Fields that name a course by number, matched to the courses listed elsewhere in the file. */
const COURSE_ID = /^(?:golf)?(?:course|club|facility)(?:snapshot|global)?id$/

const nameOf = (v: unknown): string | undefined => {
  const s = text(v) ?? (isObj(v) ? first(fields(v), ['name', 'coursename', 'fullname', 'clubname', 'title', 'displayname'], text) : undefined)
  return s && /[a-z]/i.test(s) ? s.slice(0, 80) : undefined
}

function readCourse(f: Map<string, unknown>, byId: Map<string, CourseInfo>): CourseInfo | undefined {
  const inFile = [...f].flatMap(([k, v]) => (COURSE_ID.test(k) && (typeof v === 'string' || typeof v === 'number') ? byId.get(`${k}:${v}`) ?? byId.get(`id:${v}`) ?? [] : []))[0]
  const nested = ['course', 'golfcourse', 'club', 'facility'].map((k) => f.get(k)).find(isObj)
  const name = first(f, COURSE, nameOf) ?? inFile?.name
  const pars = (nested && first(fields(nested), ['holepars', 'pars', 'holes'], parList)) ?? inFile?.pars
  return name || pars ? { name, pars } : undefined
}

function readRound(f: Map<string, unknown>, around: Around, byId: Map<string, CourseInfo>, rule: DateRule): Found | 'no date' | undefined {
  // The score can sit one level down, beside a date and course on the outside.
  const inside = ['scorecard', 'score', 'scoring', 'result', 'results', 'stats', 'statistics', 'summary', 'totals', 'details', 'round'].map((k) => f.get(k)).filter(isObj).map(fields)
  const all = [f, ...inside]
  const look = <T>(names: string[], read: (v: unknown) => T | undefined): T | undefined => {
    for (const x of all) {
      const v = first(x, names, read)
      if (v !== undefined) return v
    }
    return undefined
  }

  const own = all.map((x) => readCourse(x, byId)).find((x) => x?.name || x?.pars)
  const course: CourseInfo = { name: own?.name ?? around.course?.name, pars: own?.pars ?? around.course?.pars }
  const said = look(COUNT, (v) => whole(v, 1, 18))
  let card: Card | undefined
  for (const x of all) if ((card = readCard(x, said, course.pars))) break
  const total = look(TOTAL, (v) => whole(v, card ? 18 : said === 9 ? 23 : 45, 250)) // A score like 19 is over par, not a total.

  const golfy = all.some((x) => [...x.keys()].some((k) => GOLF.has(k)))
  const played = card?.strokes.filter((x) => x !== null).length ?? 0
  if (card ? !(golfy || course.name || [...f.keys()].some((k) => k.includes('hole'))) : total === undefined || !(golfy || course.name)) return undefined

  const at = look(DATE, (v) => readDate(v, rule)) ?? around.at
  // A course's own card looks like a round with no date; so does a round nobody dated.
  if (at === undefined) return course.name && total !== undefined ? 'no date' : undefined

  const assumed18 = !card && said !== 9 && said !== 18
  const size = card ? card.strokes.length : said === 9 ? 9 : 18
  if (!card) {
    if (assumed18 && said !== undefined) return undefined // Part of a round, with nothing to say which holes.
    if (total! < size * 2.5 || total! > size * 12) return undefined
    // Without a hole count, a low total may be nine holes: too unsure to keep.
    if (assumed18 && total! < 60) return undefined
  }
  const sum = card?.strokes.reduce<number>((a, x) => a + (x ?? 0), 0)
  // With every hole there, the holes are the total. Otherwise what the file says, if it can be.
  const strokes = card ? (played === size || total === undefined || total < sum! ? sum! : total) : total!
  const holeStrokes = card?.strokes ?? Array<null>(size).fill(null)

  const round: PastRound = {
    id: `file:${hash([at, course.name ?? '', holeStrokes.join(), strokes].join('|'))}`,
    source: 'file',
    at,
    courseName: course.name ?? 'Unknown course',
    holeStrokes,
    strokes,
  }

  const parSum = card?.pars?.every((p) => p) ? card.pars.reduce<number>((a, p) => a + (p ?? 0), 0) : undefined
  const par = parSum ?? look(PAR, (v) => whole(v, size * 3, size * 5))
  if (!card || played === size) {
    if (par !== undefined) round.toPar = strokes - par
    else {
      const over = look(TO_PAR, (v) => (typeof v === 'string' && /^\s*e(ven)?\s*$/i.test(v) ? 0 : whole(v, -20, 120)))
      if (over !== undefined) round.toPar = over
    }
  }

  // Putts count only when every hole played has them: a part total makes putting look great.
  const each = card?.putts?.filter((_, i) => card.strokes[i] !== null)
  const putts = each?.length && each.every((x) => x !== null) ? each.reduce<number>((a, x) => a + (x ?? 0), 0) : look(PUTTS, (v) => whole(v, 1, 150))
  if (putts !== undefined && putts >= (card ? played : size) && putts < strokes) round.putts = putts

  // A plain "no" on a par 3 only means there's no fairway there, so those need the pars.
  const ways = card?.fairways?.map((v, i) => {
    const w = way(v)
    const p = card.pars?.[i]
    return p === 3 || (w === 'miss' && !p) ? undefined : w
  })
  const fairways = (ways && count(ways)) ?? all.map((x) => hitOf(x, ['fairwayshit', 'fir', 'fairwayhits'], ['fairwaystotal', 'totalfairways', 'fairwaychances', 'fairwayspossible', 'fairwayattempts', 'fairways'], size, parSum === undefined ? undefined : card?.pars?.filter((p) => p !== 3).length)).find(Boolean)
  if (fairways) round.fairways = fairways
  const greens = (card?.greens && count(card.greens.map(way))) ?? all.map((x) => hitOf(x, ['greensinregulation', 'greenshit', 'gir', 'girs'], ['greenstotal', 'totalgreens', 'greenchances', 'girtotal', 'girchances', 'greens'], size, !card || played === size ? size : undefined)).find(Boolean)
  if (greens) round.greens = greens

  const diff = size === 18 && (!card || played === size) ? look(DIFFERENTIAL, num) : undefined
  if (diff !== undefined && diff >= -10 && diff <= 60) round.handicap = diff

  return { round, player: first(f, PLAYER, nameOf) ?? (around.shared ? first(f, ['name'], nameOf) : undefined), assumed18 }
}

/** Courses listed in the file, by id, and which part of its slashed dates is the month, where a date settles it. */
function survey(json: unknown): { byId: Map<string, CourseInfo>; dayFirst: boolean; monthFirst: boolean } {
  const byId = new Map<string, CourseInfo>()
  let dayFirst = false
  let monthFirst = false
  visit(json, (o, path) => {
    const f = fields(o)
    for (const k of DATE) {
      const m = text(f.get(k))?.match(SLASHED)
      if (!m) continue
      if (Number(m[1]) > 12) dayFirst = true
      if (Number(m[2]) > 12) monthFirst = true
    }
    const listed = /course|club|facilit/.test(path)
    const ids = [...f].filter(([k, v]) => (COURSE_ID.test(k) || (listed && (k === 'id' || k === 'uuid'))) && (typeof v === 'string' || typeof v === 'number'))
    if (!ids.length) return
    const name = first(f, listed ? ['name', ...COURSE] : COURSE, nameOf)
    if (!name) return
    const info: CourseInfo = { name, pars: first(f, ['holepars', 'pars', 'holes'], parList) }
    for (const [k, v] of ids) {
      const key = `${k === 'uuid' ? 'id' : k}:${v}`
      if (!byId.has(key)) byId.set(key, info)
    }
  })
  return { byId, dayFirst: dayFirst && !monthFirst, monthFirst }
}

/** Every object in the file, with the tidied name of the field or list it's in. Stops below one when told to. */
function visit(json: unknown, each: (o: Obj, path: string, carry: Around) => boolean | Around | void) {
  const stack: { v: unknown; path: string; depth: number; carry: Around }[] = [{ v: json, path: '', depth: 0, carry: { shared: false } }]
  let nodes = 0
  while (stack.length) {
    const { v, path, depth, carry } = stack.pop()!
    if (typeof v !== 'object' || v === null || depth > MAX_DEPTH) continue
    if (++nodes > MAX_NODES) throw new Error('This file is too big to look through.')
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) if (typeof v[i] === 'object') stack.push({ v: v[i], path, depth: depth + 1, carry })
      continue
    }
    const said = each(v as Obj, path, carry)
    if (said === true) continue
    const next = typeof said === 'object' ? said : { shared: false }
    for (const k of Object.keys(v).reverse()) {
      const child = (v as Obj)[k]
      if (typeof child === 'object' && child !== null) {
        const n = norm(k)
        // Only golfers in the same round share its date and course.
        stack.push({ v: child, path: n, depth: depth + 1, carry: Array.isArray(child) && GROUP.test(n) ? { ...next, shared: true } : { shared: false } })
      }
    }
  }
}

/** Reads a file's text: one JSON document, or one on each line. */
export function readJson(raw: string): unknown {
  const s = raw.replace(/^\uFEFF/, '').trim()
  if (!s) throw new Error('That file is empty.')
  if (s.startsWith('PK')) throw new Error('That is a zip file. Tap it in the Files app to open it, then choose the .json file inside.')
  try {
    return JSON.parse(s)
  } catch {
    const lines = s.split(/\r?\n/).filter((l) => l.trim())
    if (lines.length > 1 && lines.every((l) => l.trimStart().startsWith('{'))) {
      try {
        return lines.map((l) => JSON.parse(l) as unknown)
      } catch {
        // Not that either.
      }
    }
    throw new Error("That file couldn't be read. It has to be a .json file, saved in full.")
  }
}

/** The rounds in any JSON file. Throws, in words for the person, when there are none. */
export function findRounds(json: unknown, bag: Club[]): FoundRounds {
  if (is18BirdiesFile(json)) return { ...parse18Birdies(json, bag), from: '18birdies', players: [], playerOf: {}, assumed18: 0, monthFirst: false }
  if (isObj(json) && (json.app === BACKUP_APP || json.app === COURSES_APP)) {
    throw new Error('This is a file Caddy saved, not a list of rounds. Bring it back with Restore Backup in Courses & Settings, or with I Have a Caddy Backup on the first welcome page.')
  }

  const { byId, dayFirst, monthFirst } = survey(json)
  const rule: DateRule = { dayFirst, unsure: false }
  const rounds = new Map<string, Found>()
  let noDate = 0
  visit(json, (o, _path, carry) => {
    const f = fields(o)
    const found = readRound(f, carry, byId, rule)
    if (found === 'no date') noDate++
    else if (found) {
      if (rounds.size >= MAX_IMPORT_ROUNDS) throw new Error(`This file has more than ${MAX_IMPORT_ROUNDS} rounds, the most the app can take at once.`)
      // The same card for two golfers is two rounds; the same one twice is not.
      const key = `${found.round.id}|${found.player ?? ''}`
      if (!rounds.has(key)) rounds.set(key, found)
      return true
    }
    return { at: first(f, DATE, (v) => readDate(v, rule)), course: readCourse(f, byId), shared: false }
  })

  const found = [...rounds.values()]
  if (!found.length) {
    throw new Error(
      noDate
        ? `This file has ${noDate === 1 ? 'a score' : 'scores'} but no dates, so ${noDate === 1 ? "it can't" : "they can't"} be added as rounds.`
        : "No golf rounds were found in this file. A round needs a date, and a total or a score for each hole.",
    )
  }
  const names = [...new Set(found.map((x) => x.player).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b))
  const several = names.length > 1
  // Two golfers' equal cards share an id until one golfer is picked.
  const history = found.map((x) => (several && x.player ? { ...x.round, id: `file:${hash(`${x.round.id}|${x.player}`)}` } : x.round))
  const times = history.map((h) => h.at)
  return {
    from: 'file',
    history,
    shots: [],
    unmatchedClubs: [],
    skipped: noDate,
    firstAt: times.reduce((a, b) => Math.min(a, b)),
    lastAt: times.reduce((a, b) => Math.max(a, b)),
    players: several ? names : [],
    playerOf: several ? Object.fromEntries(history.flatMap((h, i) => (found[i].player ? [[h.id, found[i].player!]] : []))) : {},
    assumed18: found.filter((x) => x.assumed18).length,
    monthFirst: rule.unsure && !dayFirst && !monthFirst,
  }
}

/** Just one golfer's rounds, out of a file with several. */
export function onlyPlayer(found: FoundRounds, player: string): FoundRounds {
  const history = found.history.filter((h) => found.playerOf[h.id] === player)
  const times = history.map((h) => h.at)
  return { ...found, history, firstAt: Math.min(...times), lastAt: Math.max(...times), players: [] }
}
