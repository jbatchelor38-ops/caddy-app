import { describe, expect, it } from 'vitest'
import { isTelling, readTold } from '../domain/spoken'
import type { Club } from '../domain/types'

const bag: Club[] = ([['Driver', 230], ['4 Hybrid', 190], ['6 Iron', 163], ['7 Iron', 150], ['8 Iron', 138], ['Gap Wedge', 98], ['Sand Wedge', 82], ['Putter', 0]] as const)
  .map(([name, carry], i) => ({ id: `c${i}`, name, carry, enabled: true }))
const kind = (s: string) => readTold(s, { bag, par: () => 4, that: 4, last: 3 })?.kind

describe('what you say about a shot is a note, not a question', () => {
  it.each(`I hit my seven iron and it landed on the back of the green
my seven iron was way off
used my seven iron there and caught a gust
hit driver down the middle about two thirty
hit my driver right down the middle
driver was great off the tee
seven iron from one fifty and it landed pin high
I swung too hard on that one
that seven iron felt off
came over the top with the driver
wind got it
wind took that one
that chip rolled off the green
I should have hit more club
should have used the eight iron
need to take more club next time
the ball was sitting down in the grass
I had a terrible lie in the rough and just punched it out
sand wedge from the bunker and left it in there
good contact but it drifted
that was my best drive of the day
took a mulligan there
the greens are slow today
I looked up on that chip
hit the cart path and bounced way up there
hit seven iron from the fairway to about ten feet
gap wedge to six feet
driver in the fairway
my driver is killing me today
nice and easy eight iron on the green
laid up with a six iron`.split('\n'))('%s', (s) => expect(kind(s)).toBe('note'))
})

describe('questions still get answers', () => {
  it.each(`my distances
yardage to the pin
the wind
safe play
one fifty
what should I hit
so what do I hit here
how far do i hit my seven iron
distance to the front of the green
what if I'm in the deep rough
should I go for it
plan for this hole
pre shot routine
how am I doing
best club from here
one fifty to a back right pin
club for one fifty
help me with my putting
give me the yardage
I want to know how far it is to the water
where's the trouble
is there water on the right
I keep slicing my driver`.split('\n'))('%s', (s) => expect(kind(s)).toBeUndefined())
})

it('scores, clubs and lies are read as before', () => {
  expect(kind('I made a five with two putts')).toBe('score')
  expect(kind("I'm in the rough")).toBe('lie')
  expect(kind('use my seven iron')).toBe('club')
  expect(kind("I'm going to hit my seven iron")).toBe('club')
  expect(kind('hit seven iron')).toBe('club')
  expect(isTelling('Should I hit seven iron?')).toBe(false)
})
