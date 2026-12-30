import type { SchemeId } from './scheme'

/** [longitude, latitude], the GeoJSON order MapLibre and Turf use. */
export type LngLat = [number, number]

export interface GreenPoints {
  front?: LngLat
  middle?: LngLat
  back?: LngLat
}

export type HazardKind = 'water' | 'bunker' | 'trees' | 'ob'

/**
 * Trouble on a hole, mapped with one or two taps: where it starts and where
 * it ends, as you'd walk past it. One tap is a spot (a pot bunker, a tree).
 */
export interface Hazard {
  id: string
  kind: HazardKind
  a: LngLat
  b?: LngLat
}

export interface Hole {
  number: number
  par: number
  handicap?: number
  /** Scorecard yardage by tee name. */
  yards?: Record<string, number>
  tee?: LngLat
  /** Where you like your tee shot to finish: on a dogleg, the caddy aims here instead of at the green. */
  fairway?: LngLat
  green: GreenPoints
  hazards?: Hazard[]
  /** The tee and green came from OpenStreetMap and you haven't moved them yet. */
  fromOsm?: boolean
}

/** USGA Course Rating and Slope Rating for one nine from one set of tees (9-hole values). */
export interface TeeRating {
  rating: number
  slope: number
}

export interface Nine {
  name: string
  holes: Hole[]
  /** 9-hole ratings by tee name, for the handicap. Two nines add up to the 18-hole rating. */
  ratings?: Record<string, TeeRating>
}

export interface Course {
  id: string
  name: string
  /** Rough centre, used to open the map before holes are mapped. */
  center: LngLat
  nines: Nine[]
  tees: string[]
  note?: string
  updatedAt: number
  /** Added from the courses in your imported rounds ('18birdies', whichever file they came from), or by you. */
  source?: '18birdies' | 'added'
  /** One of your favorites: listed first. */
  favorite?: boolean
  /** Where it is isn't known yet, so `center` is a stand-in: find it on the map before playing. */
  unplaced?: boolean
  /** Pars are stand-ins (all 4s) until OpenStreetMap or you fill them in. */
  parsUnchecked?: boolean
  /** Total par for 18 (or 9) holes, worked out from your imported scores. */
  historyPar?: number
}

export type FairwayResult = 'hit' | 'left' | 'right' | 'short' | 'long'
/**
 * Approach into the green: on it in regulation, missed short or long, or
 * already too many shots in to have a chance at it. No chance is a missed
 * green, but says nothing about which way you miss.
 */
export type GreenResult = 'hit' | 'short' | 'long' | 'noChance'

export interface HoleScore {
  strokes?: number
  putts?: number
  fairway?: FairwayResult
  /** What you tapped for the green. When set, it wins over what strokes and putts say. */
  green?: GreenResult
  penalties?: number
  /** Length of the first putt in feet (a bucket's middle), for strokes gained putting. */
  firstPutt?: number
  /** Missed the green: did you get up and down (one shot on, then one putt)? */
  upDown?: boolean
}

export interface Round {
  id: string
  courseId: string
  courseName: string
  /** Indexes into course.nines, in playing order (1 entry = 9-hole round). */
  nineOrder: number[]
  tee: string
  startedAt: number
  finishedAt?: number
  scores: HoleScore[]
  /** Index of the hole on screen, 0-based in playing order. */
  current: number
  /** The others in your group, for keeping their score. Not part of your stats. */
  group?: GroupPlayer[]
  /** When a finished round was last corrected. */
  editedAt?: number
  /** The course's scorecard as it was, kept once the course's card changes after this round. */
  card?: RoundCard
  /** What you set out to shoot, picked before or during the round. */
  goal?: RoundGoal
  /** You'd rather not see your running total while you play. */
  quiet?: boolean
  /** Played in Tournament Mode: distances and scoring only while it's going. */
  tournament?: boolean
  /** Each time Tournament Mode was switched once the round was under way, by hole from 1. */
  tournamentLog?: { hole: number; on: boolean }[]
  /** Where you put the pin in Green View, by hole index from 0. Only for that day. */
  pins?: Record<number, LngLat>
  /** The round as it was finished, kept from the first correction so it can always be put back. */
  original?: RoundOriginal
}

/** A scoring goal: `target` is the most strokes that still makes it. */
export interface RoundGoal {
  kind: 'break' | 'best' | 'handicap' | 'custom'
  target: number
}

/**
 * The scorecard a finished round was played on, in playing order, for the
 * round's own tees. A value the card didn't have then is left out, and the
 * course's own is used if it's filled in later.
 */
export interface RoundCard {
  holes: { par: number; handicap?: number; yards?: number }[]
  /** 9-hole ratings, one for each nine played. */
  ratings?: (TeeRating | null)[]
}

/** Everything a correction can change about a finished round. */
export interface RoundOriginal {
  courseId: string
  courseName: string
  nineOrder: number[]
  tee: string
  scores: HoleScore[]
  group?: GroupPlayer[]
  card?: RoundCard
  /** The round's shots logged in the app. */
  shots: Shot[]
}

/** Someone you're playing with: a name and their strokes on each hole. */
export interface GroupPlayer {
  id: string
  name: string
  /** Strokes per hole in playing order; null where none was entered. */
  strokes: (number | null)[]
}

export interface Club {
  id: string
  name: string
  /** Average carry in yards. */
  carry: number
  enabled: boolean
  /**
   * You turned down a suggested carry for this club: keep this number, and
   * don't suggest a change again until this many more good shots are logged.
   */
  kept?: { carry: number; shots: number }
}

export type Units = 'yards' | 'meters'
export type Appearance = 'auto' | 'light' | 'dark'
/** How the caddy talks. The advice and the numbers are the same in every one. */
export type Persona = 'supportive' | 'analytical' | 'tour' | 'buddy' | 'joker'
export type BigYards = 'front' | 'back'

export interface Settings {
  units: Units
  keepScreenOn: boolean
  imagery: 'esri' | 'usgs'
  /** What the caddy counts in "plays like" distances. */
  useWind: boolean
  useElevation: boolean
  useTemperature: boolean
  /** Show where the ball will probably finish on the hole map. */
  landingArea: boolean
  /** Zoom the hole map in to the green as you get near it. */
  zoomGreen: boolean
  /** Uses less battery: the screen may sleep, and GPS rests away from the map. */
  batterySaver?: boolean
  /** The first-time welcome was finished or skipped. */
  setupDone?: boolean
  /** Mental-game tips during a round. All when not set. */
  coachTips?: 'few' | 'off'
  /** What you call your caddy. "Caddy" when not set. */
  caddyName?: string
  /** Say only the club and the number, with the reasons a tap away. */
  brief?: boolean
  /** The edge of the green shown biggest on the Hole tab. The middle when not set. */
  bigYards?: BigYards
  /** How the caddy talks. Plain when not set. */
  persona?: Persona
  /** How hard the practice targets are. Normal when not set. */
  practiceLevel?: 'easier' | 'harder'
  /** The distance you like to have left into a green, in yards. Worked out from your clubs when not set. */
  approachYards?: number
  /** Light, Dark, or Auto (follow the phone). */
  appearance: Appearance
  /** The app's colors. Green and gold when not set. */
  scheme?: SchemeId
  /** When a backup file was last saved or shared. */
  lastBackupAt?: number
  /** Fingerprint of the user's own data at that backup. */
  lastBackupSig?: string
}

/**
 * One full shot: where it started, what you aimed at, and where it
 * finished. Logged in the app, or imported from another app.
 */
/** Where the ball was sitting when you hit it. */
export type BallLie = 'tee' | 'fairway' | 'lightRough' | 'deepRough' | 'fairwayBunker' | 'greensideBunker' | 'recovery'
/** The slope under your feet: uphill, downhill, or the ball above or below them. */
export type Stance = 'up' | 'down' | 'above' | 'below'

export interface Shot {
  id: string
  source: 'app' | '18birdies'
  /** When it was hit (ms). */
  at: number
  roundId?: string
  /** Hole number on its nine (imports) or index in the round (app). */
  hole?: number
  /** Name as logged, e.g. "7 Iron". Matched to the bag by name. */
  clubName: string
  clubId?: string
  from: LngLat
  /** Where the phone was when you tapped, when that isn't where the ball was: in the cart by the tee box. */
  phone?: LngLat
  /** Where the ball finished; missing until it's marked. */
  to?: LngLat
  /** What you aimed at (app shots only). */
  aim?: LngLat
  /** Straight-line yards to the aim point, and what it played like. */
  aimYards?: number
  playsLike?: number
  /** Left out of the club's clean distance: a mishit, unless `partial` says otherwise. */
  excluded?: boolean
  /** Left out because it was a part swing or a punch on purpose, so it isn't a mishit either. */
  partial?: boolean
  /** Where the ball was, when you said (or you were on the tee). */
  lie?: BallLie
  stance?: Stance
  /** How sure GPS was of the start and the finish, in yards. */
  fromError?: number
  toError?: number
  /** The club the caddy recommended when it was hit. */
  advised?: string
  /** The weather it was hit in, when there was a fresh reading. */
  wind?: { mph: number; from: number }
  tempF?: number
}

export interface MissCounts {
  hit: number
  left: number
  right: number
  short: number
  long: number
  /** Holes it was tracked on. */
  tracked: number
}

/** A past round brought in from another app: totals only, kept as history. */
export interface PastRound {
  /** e.g. "18birdies:<their id>", so importing the same file twice adds nothing. */
  id: string
  /** 'file' for any other .json file. Its rounds can be a total with no holes (every hole null). */
  source: '18birdies' | 'file'
  at: number
  courseName: string
  /** Strokes per hole; null where none was entered. */
  holeStrokes: (number | null)[]
  strokes: number
  /** Strokes over par, as the other app worked it out. */
  toPar?: number
  fairways?: MissCounts
  greens?: MissCounts
  putts?: number
  handicap?: number
  /** When it was imported into the app. */
  importedAt?: number
  /** Where it was played, which 18Birdies' file doesn't say: added by you. */
  details?: PastDetails
  /** You said this isn't the round kept in the app that day. */
  separate?: boolean
}

/** What you add to an imported round so its holes, pars and ratings are known. */
export interface PastDetails {
  courseId: string
  nineOrder: number[]
  tee: string
  /** Total putts, only when the file had none. */
  putts?: number
  addedAt: number
  /** The course's scorecard as it was, kept once the course's card changes. */
  card?: RoundCard
}
