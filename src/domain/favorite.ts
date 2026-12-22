import { statsForClub } from './learning'
import type { ClubStats } from './learning'
import { fullWedge } from './strategy'
import type { Club } from './types'

/** Clean shots with a wedge before it can be called your steadiest. */
const MIN_SHOTS = 10
/** How much tighter than your full wedge another one has to be. */
const TIGHTER = 0.7

export interface Favorite {
  yards: number
  /** 'you': you chose it. 'shots': your steadiest wedge. 'full': your full wedge, until the shots say more. */
  from: 'you' | 'shots' | 'full'
  club?: Club
}

/** The distance worth leaving into a green: the one you chose, else your steadiest wedge, else a full one. */
export function favoriteDistance(bag: Club[], stats: ClubStats[], chosen?: number): Favorite {
  if (chosen) return { yards: chosen, from: 'you' }
  const full = fullWedge(bag)
  const tight = (c: Club) => {
    const s = statsForClub(stats, c)
    return s && s.count >= MIN_SHOTS && s.average > 0 ? s.distanceSpread / s.average : undefined
  }
  const wedges = bag
    .filter((c) => c.enabled && c.carry >= 60 && c.carry <= 130)
    .map((club) => ({ club, tight: tight(club) }))
    .filter((x): x is { club: Club; tight: number } => x.tight !== undefined)
    .sort((a, b) => a.tight - b.tight)
  const mine = wedges.find((x) => x.club.carry === full)
  const best = wedges[0]
  if (mine && best.club !== mine.club && best.tight <= mine.tight * TIGHTER) return { yards: best.club.carry, from: 'shots', club: best.club }
  return { yards: full, from: 'full', club: bag.find((c) => c.enabled && c.carry === full) }
}
