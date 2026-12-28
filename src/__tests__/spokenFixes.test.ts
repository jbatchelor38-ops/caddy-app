import { describe, expect, it } from 'vitest'
import { holesMeant, mergeTold, readTold, wantsUndo, yesNo } from '../domain/spoken'
import type { Club } from '../domain/types'

const bag = [
  { id: 'd', name: 'Driver', carry: 230, enabled: true },
  { id: '7', name: '7 Iron', carry: 150, enabled: true },
  { id: 'h', name: '4 Hybrid', carry: 190, enabled: true },
] as Club[]
// Hole 3 is a par 3, hole 5 a par 5, the rest par 4. You're on hole 5.
const par = (h?: number) => (h === 3 ? 3 : h === 5 || h === undefined ? 5 : 4)
const read = (t: string) => readTold(t, { bag, par, that: 4, last: 3 })

describe('the phrases in the brief', () => {
  it.each([
    ['I got a five with two putts.', { strokes: 5, putts: 2 }],
    ['Bogey, two putts, missed the fairway left.', { strokes: 6, putts: 2, fairway: 'left' }],
    ['I hit the fairway and missed the green short.', { fairway: 'hit', green: 'short' }],
  ])('%s', (t, score) => expect(read(t)).toMatchObject({ kind: 'score', score }))
  it('changes the score just given', () => {
    expect(read('Make that a six instead.')).toEqual({ kind: 'score', hole: 4, fixes: 'that', score: { strokes: 6 }, check: [] })
    // As the phone's engine sometimes writes it.
    expect(read('make that six instead')).toMatchObject({ hole: 4, score: { strokes: 6 } })
  })
  it('changes the last hole, by that hole\u2019s par', () => {
    expect(read('Change my last hole to a par.')).toEqual({ kind: 'score', hole: 3, fixes: 'last', score: { strokes: 3 }, check: [] })
    expect(read('set the last hole to bogey')).toMatchObject({ hole: 3, score: { strokes: 4 } })
    expect(read('the last hole was a five with two putts')).toMatchObject({ hole: 3, score: { strokes: 5, putts: 2 } })
  })
  it('adds a penalty instead of replacing', () => {
    for (const t of ['Add one penalty stroke.', 'and one penalty stroke', 'have one penalty stroke', 'add a penalty', 'one penalty stroke']) expect(read(t), t).toMatchObject({ kind: 'score', hole: 4, addPenalties: 1, score: {} })
    expect(read('take off one penalty')).toMatchObject({ addPenalties: -1 })
    expect(read('five with two putts and one penalty')).toMatchObject({ score: { strokes: 5, putts: 2, penalties: 1 } })
  })
  it.each([
    ['I chunked that seven iron.', ['fat'], true, undefined],
    ['That was a good drive.', ['good'], false, undefined],
    ['I topped my hybrid.', ['topped'], true, undefined],
    ['Missed it right.', ['right'], false, undefined],
    ['That was a punch shot.', [], false, true],
    ['Hit it thin but it ended up on the green.', ['thin'], true, undefined],
  ])('%s', (t, tags, mishit, part) => {
    const n = read(t)
    expect(n).toMatchObject({ kind: 'note', tags, mishit })
    expect(n?.kind === 'note' && n.part).toBe(part)
  })
})

describe('other ways to say it', () => {
  it.each([
    ['change it to a par', 4, 4], ['no wait change that to a bogey', 4, 5], ['actually it was a five', 4, 5], ['no a five', 4, 5],
    ['it should be a seven', 4, 7], ['change hole 3 to a bogey', 3, 4], ['make hole two a six', 2, 6], ['make that a six not a five', 4, 6],
  ])('%s', (t, hole, strokes) => expect(read(t)).toMatchObject({ kind: 'score', hole, score: { strokes } }))
  it('changes only the putts', () => expect(read('make that three putts')).toMatchObject({ hole: 4, score: { putts: 3 } }))
  it('hears "for one putt" as a four', () => expect(read('for one putt hit the fairway')).toMatchObject({ score: { strokes: 4, putts: 1, fairway: 'hit' } }))
  it('leaves questions and small talk alone', () => {
    for (const t of ['how did I play my last hole', 'what club should I hit', 'nice day', 'it was windy', 'my driver', 'the last one was mine']) expect(read(t)?.kind === 'score', t).toBe(false)
  })
  it('still uses a club when told to', () => {
    expect(read('hit my driver')).toMatchObject({ kind: 'club' })
    expect(read('use my seven iron')).toMatchObject({ kind: 'club' })
  })
  it('knows undo from no', () => {
    expect(wantsUndo('Undo that.')).toBe(true)
    expect(wantsUndo('undo that last score')).toBe(true)
    expect(wantsUndo('I got a five')).toBe(false)
    expect(yesNo('undo that')).toBeUndefined()
  })
})

describe('which hole you mean', () => {
  it('is the last one with a score', () => expect(holesMeant([{ strokes: 4 }, { strokes: 5 }, {}], 3)).toEqual({ that: 2, last: 2 }))
  it('could be either once this hole has a score', () => expect(holesMeant([{ strokes: 4 }, { strokes: 5 }], 2)).toEqual({ that: 2, last: 2, or: 1 }))
  it('is the one just saved when there is one', () => expect(holesMeant([{ strokes: 4 }, {}, {}], 3, 1).that).toBe(1))
  it('is this one on the first hole', () => expect(holesMeant([{}, {}], 1)).toEqual({ that: 1, last: 1 }))
})

describe('adding to what is on the card', () => {
  const say = (t: string) => read(t) as Extract<ReturnType<typeof read>, { kind: 'score' }>
  it('counts a penalty as a stroke and says so', () => {
    const m = mergeTold({ strokes: 5, putts: 2, penalties: 1 }, say('add one penalty stroke'))
    expect(m.score).toEqual({ strokes: 6, putts: 2, penalties: 2 })
    expect(m.check[0]).toContain('your 5 a 6')
  })
  it('takes one off, never below none', () => {
    expect(mergeTold({ strokes: 6, penalties: 1 }, say('take off one penalty')).score).toEqual({ strokes: 5 })
    expect(mergeTold({ strokes: 6 }, say('take off one penalty')).score).toEqual({ strokes: 6 })
  })
  it('keeps the rest of the hole when the score changes', () => expect(mergeTold({ strokes: 5, putts: 2, fairway: 'left' }, say('make that a six')).score).toEqual({ strokes: 6, putts: 2, fairway: 'left' }))
  it('drops putts that no longer fit', () => expect(mergeTold({ strokes: 5, putts: 3 }, say('make that a three')).score).toEqual({ strokes: 3 }))
  it('keeps putts and penalties when you meant a different score', () => {
    const first = mergeTold({}, say('a 5 with 2 putts and 1 penalty')).score
    expect(mergeTold(first, say('Oh, I meant to say a 6.')).score).toEqual({ strokes: 6, putts: 2, penalties: 1 })
  })
})

describe('correcting yourself', () => {
  it.each([
    ['Oh, I meant to say a 6.', { strokes: 6 }], ['i meant to say six', { strokes: 6 }], ['oh i meant a six', { strokes: 6 }],
    ['oh sorry I meant six', { strokes: 6 }], ['no I said a six', { strokes: 6 }], ['oh, make that a six', { strokes: 6 }],
    ['I meant to say a bogey', { strokes: 5 }], ['I meant to say three putts', { putts: 3 }], ['I should have said a six', { strokes: 6 }],
    ['oh I meant to say a six with three putts', { strokes: 6, putts: 3 }],
  ])('%s', (t, score) => expect(read(t)).toEqual({ kind: 'score', hole: 4, fixes: 'that', score, check: [] }))
  it('knows how the phone mishears it', () => {
    expect(read('Shanked with two putts')).toEqual({ kind: 'score', score: { strokes: 6, putts: 2 }, check: [] })
    expect(read('i that a five with two putts')).toEqual({ kind: 'score', score: { strokes: 5, putts: 2 }, check: [] })
    expect(read('do i meant to say a six')).toMatchObject({ hole: 4, fixes: 'that', score: { strokes: 6 } })
  })
  it('takes "oh" alone as a new score, for the hole you are on', () => expect(read('oh I made a six')).toEqual({ kind: 'score', score: { strokes: 6 }, check: [] }))
})
