import type { Course, Hole, Nine, TeeRating } from '../domain/types'

// Scorecards from the public GolfPass listings for Pines/Sands and Sands/Lakes
// (checked Dec 2026). Both listings agree on par and yardage for every nine.
// Handicaps change with the pairing at a 27-hole club; these follow the
// Lakes-Pines and Pines-Sands cards. Check them against the club's own card.
// OpenStreetMap only has the course outline, no holes or greens, so tee and
// green positions start empty and are mapped in the app.
const TEES = ['Blue', 'White', 'Gold', 'Red'] as const
type Tee = (typeof TEES)[number]

interface NineCard {
  name: string
  par: number[]
  hcp: number[]
  yards: Record<Tee, number[]>
  ratings: Record<Tee, TeeRating>
}

// Men's Course and Slope Ratings for the three 18-hole pairings, from the
// public GolfPass listings (checked Dec 2026):
//            Lakes/Pines   Sands/Lakes   Pines/Sands
//   Blue     71.5 / 128    71.5 / 126    70.6 / 123
//   White    69.8 / 123    69.6 / 117    69.1 / 120
//   Gold     65.6 / 110    65.8 / 109    65.2 / 108
//   Red      62.9 / 100    62.8 / 100    61.7 /  98
// Each nine's own 9-hole values below are solved from those three, so any two
// nines add back up to the listed 18-hole rating, and the average of their
// slopes gives the listed slope. Check them against the club's card or the
// USGA's rating lookup; they can be changed on the course page.

const LAKES: NineCard = {
  name: 'Lakes',
  par: [4, 3, 4, 5, 3, 4, 5, 4, 4],
  hcp: [7, 15, 1, 5, 11, 3, 13, 9, 17],
  yards: {
    Blue: [413, 186, 429, 487, 196, 410, 526, 382, 352],
    White: [347, 174, 417, 476, 181, 385, 500, 365, 342],
    Gold: [327, 150, 374, 419, 158, 331, 426, 309, 300],
    Red: [285, 107, 338, 376, 150, 298, 400, 273, 254],
  },
  ratings: {
    Blue: { rating: 36.2, slope: 131 },
    White: { rating: 35.15, slope: 120 },
    Gold: { rating: 33.1, slope: 111 },
    Red: { rating: 32.0, slope: 102 },
  },
}

const PINES: NineCard = {
  name: 'Pines',
  par: [4, 5, 4, 3, 4, 4, 5, 4, 3],
  hcp: [14, 6, 16, 4, 12, 18, 8, 2, 10],
  yards: {
    Blue: [338, 520, 294, 207, 415, 348, 491, 440, 217],
    White: [325, 481, 283, 180, 392, 323, 467, 404, 193],
    Gold: [300, 417, 271, 155, 323, 258, 415, 355, 173],
    Red: [282, 352, 227, 137, 259, 217, 355, 275, 131],
  },
  ratings: {
    Blue: { rating: 35.3, slope: 125 },
    White: { rating: 34.65, slope: 126 },
    Gold: { rating: 32.5, slope: 109 },
    Red: { rating: 30.9, slope: 98 },
  },
}

const SANDS: NineCard = {
  name: 'Sands',
  par: [5, 4, 4, 3, 4, 4, 3, 4, 5],
  hcp: [7, 15, 5, 17, 13, 3, 11, 1, 9],
  yards: {
    Blue: [515, 326, 414, 164, 316, 410, 167, 441, 491],
    White: [495, 318, 393, 144, 286, 397, 150, 404, 470],
    Gold: [427, 285, 348, 135, 225, 335, 135, 362, 450],
    Red: [331, 201, 310, 91, 190, 265, 127, 355, 422],
  },
  ratings: {
    Blue: { rating: 35.3, slope: 121 },
    White: { rating: 34.45, slope: 114 },
    Gold: { rating: 32.7, slope: 107 },
    Red: { rating: 30.8, slope: 98 },
  },
}

function nine(card: NineCard): Nine {
  const holes: Hole[] = card.par.map((par, i) => ({
    number: i + 1,
    par,
    handicap: card.hcp[i],
    yards: Object.fromEntries(TEES.map((t) => [t, card.yards[t][i]])),
    green: {},
  }))
  return { name: card.name, holes, ratings: cardRatings(card) }
}

function cardRatings(card: NineCard): Record<string, TeeRating> {
  return Object.fromEntries(TEES.map((t) => [t, { ...card.ratings[t] }]))
}

export const STAR_HILL_ID = 'star-hill-cape-carteret'

export function starHillCourse(): Course {
  return {
    id: STAR_HILL_ID,
    name: 'Star Hill Golf Club',
    center: [-77.0585, 34.7035],
    tees: [...TEES],
    nines: [nine(LAKES), nine(PINES), nine(SANDS)],
    note: 'Scorecard from a public listing. Check pars and yardages against the club card.',
    updatedAt: Date.now(),
  }
}

/**
 * Earlier versions only had Lakes and Pines. Adds the Sands nine to a saved
 * Star Hill course that doesn't have it yet, at the end so the existing nines
 * keep their positions (rounds refer to nines by position). Nothing that is
 * already there is changed, so mapped holes stay as they are.
 */
export function addMissingStarHillNines(course: Course): Course {
  if (course.id !== STAR_HILL_ID) return course
  const has = (name: string) => course.nines.some((n) => n.name.trim().toLowerCase() === name.toLowerCase())
  // Only the original two-nine layout gets the new nine, so a course the user
  // reshaped (renamed nines, added their own) is left alone.
  if (course.nines.length !== 2 || has(SANDS.name)) return course
  return { ...course, nines: [...course.nines, nine(SANDS)] }
}

/**
 * Saves from before handicaps have no ratings. Fills them in on Star Hill
 * nines that have none, matched by name, and leaves everything else alone.
 */
export function addMissingStarHillRatings(course: Course): Course {
  if (course.id !== STAR_HILL_ID) return course
  let changed = false
  const nines = course.nines.map((n) => {
    if (n.ratings && Object.keys(n.ratings).length) return n
    const card = [LAKES, PINES, SANDS].find((c) => c.name.toLowerCase() === n.name.trim().toLowerCase())
    if (!card) return n
    changed = true
    return { ...n, ratings: cardRatings(card) }
  })
  return changed ? { ...course, nines } : course
}
