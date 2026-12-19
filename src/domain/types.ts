/** [longitude, latitude], the GeoJSON order MapLibre and Turf use. */
export type LngLat = [number, number]

export interface GreenPoints {
  front?: LngLat
  middle?: LngLat
  back?: LngLat
}

export interface Hole {
  number: number
  par: number
  handicap?: number
  /** Scorecard yardage by tee name. */
  yards?: Record<string, number>
  tee?: LngLat
  green: GreenPoints
}

export interface Nine {
  name: string
  holes: Hole[]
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
}

export type FairwayResult = 'hit' | 'left' | 'right' | 'short' | 'long'

export interface HoleScore {
  strokes?: number
  putts?: number
  fairway?: FairwayResult
  penalties?: number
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
}

export interface Club {
  id: string
  name: string
  /** Average carry in yards. */
  carry: number
  enabled: boolean
}

export type Units = 'yards' | 'meters'
export type Appearance = 'auto' | 'light' | 'dark'

export interface Settings {
  units: Units
  keepScreenOn: boolean
  imagery: 'esri' | 'usgs'
  /** What the caddy counts in "plays like" distances. */
  useWind: boolean
  useElevation: boolean
  useTemperature: boolean
  /** Light, Dark, or Auto (follow the phone). */
  appearance: Appearance
  /** When a backup file was last saved or shared. */
  lastBackupAt?: number
  /** Fingerprint of the user's own data at that backup. */
  lastBackupSig?: string
}
