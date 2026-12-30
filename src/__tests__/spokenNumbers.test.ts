import { describe, expect, it } from 'vitest'
import { sayable } from '../domain/sayable'
import { numbersAsWords, spokenPieces } from '../domain/spokenNumbers'

describe('numbers for the natural voice', () => {
  it('says yardages like a caddy', () => {
    const say = (n: string) => numbersAsWords(n)
    expect([say('178'), say('105'), say('100'), say('110'), say('200'), say('87'), say('40'), say('7')])
      .toEqual(['one seventy-eight', 'one oh five', 'one hundred', 'one ten', 'two hundred', 'eighty-seven', 'forty', 'seven'])
    expect(numbersAsWords(sayable('5 Iron. 178 yd to the green, water 140\u2013152 yd.'))).toBe('five Iron. one seventy-eight yards to the green, water one forty to one fifty-two yards.')
  })
  it('handles big numbers, decimals, places and years', () => {
    expect(numbersAsWords('6,512 yards')).toBe('six thousand five hundred twelve yards')
    expect(numbersAsWords('2010 yards')).toBe('two thousand ten yards')
    expect(numbersAsWords('Strokes gained 1.45')).toBe('Strokes gained one point four five')
    expect(numbersAsWords('the 1st, 2nd, 12th and 18th, a 20th and 23rd')).toBe('the first, second, twelfth and eighteenth, a twentieth and twenty-third')
    expect(numbersAsWords('in 2026, 2005 and 1999')).toBe('in twenty twenty-six, two thousand five and nineteen ninety-nine')
    expect(numbersAsWords('a 3-putt')).toBe('a three-putt')
  })
  it('leaves no digits behind', () => {
    for (let n = 0; n < 12000; n += 7) expect(numbersAsWords(`${n} yards`)).toMatch(/^[a-z -]+ yards$/)
  })
})

describe('cutting an answer into pieces', () => {
  it('goes a sentence at a time and loses no words', () => {
    expect(spokenPieces('Five Iron. Aim left. Is that right?')).toEqual(['Five Iron.', 'Aim left.', 'Is that right?'])
    expect(spokenPieces('No full stop')).toEqual(['No full stop'])
    expect(spokenPieces(' ... ')).toEqual([])
  })
  it('starts sooner on a long first sentence', () => {
    const long = 'If you lay up with your gap wedge, it leaves about seventy-five yards to the middle of the green. Low risk.'
    expect(spokenPieces(long)).toEqual(['If you lay up with your gap wedge,', 'it leaves about seventy-five yards to the middle of the green.', 'Low risk.'])
  })
})
