import type { Round } from './types'

/**
 * Tournament Mode turns off the help Rule 4.3a of the Rules of Golf doesn't
 * allow during a competition: distances and directions may be measured, but
 * slope can't, wind can't be measured, and a device can't turn your position
 * into a club or a line of play, or work with how today's round is going.
 *
 * Some of what's off is allowed by the Rule (forecast wind, for one). It
 * stays off so there's less to explain to a referee. A competition can go
 * further and ban distance devices altogether (Model Local Rule G-5), which
 * the app has no way to know, so it never says it's legal.
 */
export const inTournament = (round: Pick<Round, 'tournament' | 'finishedAt'> | undefined): boolean =>
  Boolean(round?.tournament && !round.finishedAt)

/** Whether the round being played is in Tournament Mode, whichever screen is asking. */
export const tournamentOn = (d: { rounds: Round[]; activeRoundId?: string }): boolean => inTournament(d.rounds.find((r) => r.id === d.activeRoundId))

export const RULE_URL = 'https://www.randa.org/en/rog/the-rules-of-golf/rule-4'

interface Permission {
  on: boolean
  /** What it is, in the golfer's words. */
  name: string
  /** What the Rule says about it, or why it's off when the Rule would allow it. */
  why: string
}

/**
 * Every kind of help the app gives during a round, and whether Tournament
 * Mode leaves it on. Screens ask `allowed`, and the lists shown to a referee
 * come from here too, so the two can't drift apart.
 */
export const PERMISSIONS = {
  distance: { on: true, name: 'Yards to the green, the pin, mapped trouble and any spot you tap', why: 'Measuring distance is allowed, unless the committee bans distance devices.' },
  map: { on: true, name: 'The satellite map, with a limit on how far you can zoom in', why: 'Pictures of a green have to stay small: 3/8 inch for every 5 yards, at most.' },
  scoring: { on: true, name: 'Your scorecard, goal and group scores', why: 'Keeping score isn\u2019t advice.' },
  tracking: { on: true, name: 'Tracking shots and Caddy Log notes, to look at afterward', why: 'Recording your round for later is allowed.' },
  past: { on: true, name: 'Your stats and club distances from before today', why: 'Information from before the round is allowed.' },
  clubPick: { on: false, name: 'Club picks and ways to play the shot', why: 'A device can\u2019t recommend a club from where your ball is.' },
  aim: { on: false, name: 'Aim spots, landing areas and where to land it on the green', why: 'A device can\u2019t recommend a line of play.' },
  slope: { on: false, name: 'Slope, and distances changed for it', why: 'Measuring a change in height isn\u2019t allowed.' },
  weather: { on: false, name: 'Wind and temperature, and distances changed for them', why: 'A forecast is allowed, but using it to change a distance isn\u2019t clear, so it\u2019s off.' },
  today: { on: false, name: 'Tips and numbers based on how today is going', why: 'A device can\u2019t work with today\u2019s round until it\u2019s over.' },
  plan: { on: false, name: 'The Game Plan and Which Club?', why: 'Advice from before the round is allowed, but it\u2019s off so there\u2019s less to explain.' },
} satisfies Record<string, Permission>

export type Feature = keyof typeof PERMISSIONS

/** Whether this kind of help may be given now. Outside Tournament Mode, all of it may. */
export const allowed = (feature: Feature, tournament: boolean): boolean => !tournament || PERMISSIONS[feature].on

const list = (on: boolean): Permission[] => Object.values(PERMISSIONS).filter((p) => p.on === on)
export const TURNED_OFF = list(false)
export const STILL_ON = list(true)

export const TOURNAMENT_ANSWER = 'Tournament Mode is on, so I can\u2019t help with that until the round is finished.'
export const TOURNAMENT_LINES = ['Ask me for a distance, or tell me a score or a note.', 'Everything I kept to myself is back once you finish.']

/**
 * The closest the map may zoom in Tournament Mode. Clarification 4.3a/1 keeps
 * pictures of a green to 3/8 inch for every 5 yards. A web page can't measure
 * the glass, so this allows 46 points for 5 yards: 0.3 inch on a phone with
 * 153 points to the inch, and under 3/8 on anything above 122.
 */
export const maxGreenZoom = (lat: number): number => Math.log2((78271.517 * Math.cos((lat * Math.PI) / 180)) / 0.1)

type Mode = Pick<Round, 'tournament' | 'tournamentLog' | 'current'>

/**
 * Turns the mode on or off. Once the round is under way every switch is kept
 * with the round, since advice you had for part of it matters to a committee.
 */
export function switchTournament<R extends Mode>(round: R, on: boolean, underWay: boolean): R {
  const { tournament: _t, tournamentLog: log = [], ...rest } = round
  const next = underWay ? [...log, { hole: round.current + 1, on }] : on ? log : []
  return { ...rest, ...(on ? { tournament: true } : {}), ...(next.length ? { tournamentLog: next } : {}) } as R
}

/** A round deleted while it was in Tournament Mode and then put back: the app gave advice in between. */
export const afterGap = <R extends Mode & Pick<Round, 'finishedAt'>>(round: R, underWay: boolean): R =>
  inTournament(round) && underWay ? switchTournament(switchTournament(round, false, true), true, true) : round

/** "On from the start, off at Hole 3, on at Hole 5.", or nothing when it never changed. */
export function tournamentStory(round: Pick<Round, 'tournamentLog'>): string | undefined {
  const log = round.tournamentLog
  if (!log?.length) return undefined
  const steps = log.map((s) => `${s.on ? 'on' : 'off'} at Hole ${s.hole}`)
  return `Tournament Mode was ${log[0].on ? 'off' : 'on'} from the start, ${steps.join(', ')}.`
}
