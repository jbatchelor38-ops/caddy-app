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

export const RULE_URL = 'https://www.randa.org/en/rog/the-rules-of-golf/rule-4'

export const TURNED_OFF = [
  'Club picks, aim spots, landing areas and ways to play the shot',
  'Plays-like distances: slope, wind and temperature',
  'The Game Plan, and tips based on how today is going',
  'Which Club? on the Game tab',
]
export const STILL_ON = [
  'Yards to the green, the pin, mapped trouble and any spot you tap',
  'Your scorecard, stats and group scores',
  'Tracking shots and Caddy Log notes, to look at afterward',
]

export const TOURNAMENT_ANSWER = 'Tournament Mode is on, so I can\u2019t help with that until the round is finished.'
export const TOURNAMENT_LINES = ['Ask me for a distance, or tell me a score or a note.', 'Everything I kept to myself is back once you finish.']
