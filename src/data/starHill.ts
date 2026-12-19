import type { Course, Hole } from '../domain/types'

// Scorecard from the public Lakes/Pines listing on GolfPass (checked Dec 2026).
// Pars, handicaps and yardages should be checked against the club's own card.
// OpenStreetMap only has the course outline, no holes or greens, so tee and
// green positions start empty and are mapped in the app.
const TEES = ['Blue', 'White', 'Gold', 'Red'] as const
const PAR = [4, 3, 4, 5, 3, 4, 5, 4, 4, 4, 5, 4, 3, 4, 4, 5, 4, 3]
const HCP = [7, 15, 1, 5, 11, 3, 13, 9, 17, 14, 6, 16, 4, 12, 18, 8, 2, 10]
const YARDS: Record<(typeof TEES)[number], number[]> = {
  Blue: [413, 186, 429, 487, 196, 410, 526, 382, 352, 338, 520, 294, 207, 415, 348, 491, 440, 217],
  White: [347, 174, 417, 476, 181, 385, 500, 365, 342, 325, 481, 283, 180, 392, 323, 467, 404, 193],
  Gold: [327, 150, 374, 419, 158, 331, 426, 309, 300, 300, 417, 271, 155, 323, 258, 415, 355, 173],
  Red: [285, 107, 338, 376, 150, 298, 400, 273, 254, 282, 352, 227, 137, 259, 217, 355, 275, 131],
}

function hole(i: number): Hole {
  return {
    number: (i % 9) + 1,
    par: PAR[i],
    handicap: HCP[i],
    yards: Object.fromEntries(TEES.map((t) => [t, YARDS[t][i]])),
    green: {},
  }
}

export const STAR_HILL_ID = 'star-hill-cape-carteret'

export function starHillCourse(): Course {
  return {
    id: STAR_HILL_ID,
    name: 'Star Hill Golf Club',
    center: [-77.0585, 34.7035],
    tees: [...TEES],
    nines: [
      { name: 'Lakes', holes: Array.from({ length: 9 }, (_, i) => hole(i)) },
      { name: 'Pines', holes: Array.from({ length: 9 }, (_, i) => hole(i + 9)) },
    ],
    note: 'Scorecard from a public listing. Check pars and yardages against the club card.',
    updatedAt: Date.now(),
  }
}
