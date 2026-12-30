import { expect, test } from 'vitest'
import { roundShape, shapeWords } from '../domain/roundShape'
import type { Hole } from '../domain/types'

const holes = [4, 3, 5, 4, 4, 4].map((par, i) => ({ number: i + 1, par, green: {} }) as unknown as Hole)
const shape = roundShape(holes, [{ strokes: 3 }, { strokes: 3 }, { strokes: 6 }, { strokes: 6 }, { strokes: 9 }, {}])

test('each hole is marked against its own par, and one with no score stays blank', () => {
  expect(shape.map((h) => h.mark)).toEqual(['under', 'par', 'bogey', 'double', 'more', undefined])
  expect(shape.map((h) => h.over)).toEqual([-1, 0, 1, 2, 5, undefined])
})
test('reads out only the kinds of holes there were', () => {
  expect(shapeWords(shape)).toBe('1 birdie or better, 1 par, 1 bogey, 1 double bogey, 1 triple or worse')
  expect(shapeWords(shape.slice(1, 2))).toBe('1 par')
  expect(shapeWords([{}])).toBe('')
})
