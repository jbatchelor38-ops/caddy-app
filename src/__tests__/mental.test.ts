import { describe, expect, it } from 'vitest'
import { badHoleOver, breathPhase, CALM_BREATH, PRE_SHOT_ROUTINE, resetTip } from '../domain/mental'
import { GAMES, gameRecord, gamesFor, scoreMessage, starterTarget } from '../domain/practiceGames'
import { sanitize } from '../state/data'
import { parseQuestion, askCaddy } from '../state/ask'
import { defaults } from '../state/data'

describe('breathing', () => {
  it('goes in, out, then done', () => {
    expect(breathPhase(CALM_BREATH, 0).phase).toBe('in')
    expect(breathPhase(CALM_BREATH, 4.5).phase).toBe('out')
    expect(breathPhase(CALM_BREATH, 10.5)).toMatchObject({ phase: 'in', breath: 2 })
    expect(breathPhase(CALM_BREATH, 30).phase).toBe('done')
  })
  it('keeps the routine short', () => {
    expect(PRE_SHOT_ROUTINE.reduce((a, s) => a + s.seconds, 0)).toBeLessThanOrEqual(25)
  })
})

describe('reset tip', () => {
  const par4 = (s: object) => ({ score: s, par: 4 })
  it('waits for a triple for a 25 handicap, a double for a 10', () => {
    expect(badHoleOver(25)).toBe(3)
    expect(resetTip(par4({ strokes: 6, putts: 2 }), undefined, 25)).toBeUndefined()
    expect(resetTip(par4({ strokes: 6, putts: 2 }), undefined, 10)?.reason).toBe('double')
    expect(resetTip(par4({ strokes: 7, putts: 2 }), undefined, 25)?.reason).toBe('double')
    expect(resetTip(par4({ strokes: 8, putts: 2 }), undefined, 25)?.reason).toBe('blowUp')
  })
  it('names a penalty and a three-putt', () => {
    expect(resetTip(par4({ strokes: 5, penalties: 1 }), undefined, 25)?.reason).toBe('penalty')
    expect(resetTip(par4({ strokes: 5, putts: 3 }), undefined, 25)?.reason).toBe('threePutt')
  })
  it('gives a stronger reset after two in a row', () => {
    expect(resetTip(par4({ strokes: 8 }), par4({ strokes: 5, penalties: 1 }), 25)?.reason).toBe('streak')
  })
  it('says nothing after a good hole or an empty one', () => {
    expect(resetTip(par4({ strokes: 4, putts: 2 }), undefined, 25)).toBeUndefined()
    expect(resetTip(par4({}), undefined, 25)).toBeUndefined()
  })
})

describe('practice games', () => {
  const lag = GAMES.find((g) => g.id === 'lag9')!
  it('sets a starter target about 5 shots better', () => {
    expect(starterTarget(lag, 25)).toBe(5)
    expect(starterTarget(lag, 0)).toBe(8)
  })
  it('uses your best once you have played', () => {
    const scores = [
      { id: 'a', gameId: 'lag9', score: 4, at: 1 },
      { id: 'b', gameId: 'lag9', score: 6, at: 2 },
      { id: 'c', gameId: 'ladder18', score: 12, at: 3 },
    ]
    const r = gameRecord(lag, scores, 25)
    expect(r).toMatchObject({ best: 6, last: 6, toBeat: 6, starter: false, recent: 5 })
    expect(scoreMessage(lag, 7, r)).toMatch(/New best/)
    expect(scoreMessage(lag, 6, r)).toMatch(/tied/)
  })
  it('puts the weak spots first', () => {
    const { forYou, more } = gamesFor(['shortGame', 'putting'])
    expect(forYou[0].area).toBe('shortGame')
    expect(forYou.some((g) => g.area === 'routine')).toBe(true)
    expect(forYou.length + more.length).toBe(GAMES.length)
  })
  it('keeps good saved scores and drops bad ones', () => {
    const { data } = sanitize({ practice: [
      { id: 'a', gameId: 'lag9', score: 5, at: 1 },
      { id: 'b', gameId: 'lag9', score: 50, at: 1 },
      { id: 'c', gameId: 'nope', score: 1, at: 1 },
    ] })
    expect(data.practice.map((p) => p.id)).toEqual(['a'])
    expect(sanitize({}).data.practice).toEqual([])
  })
})

describe('asking the caddy', () => {
  const d = defaults()
  it('answers routine, reset and games', () => {
    expect(parseQuestion('I get nervous on the first tee', d).kind).toBe('routine')
    expect(parseQuestion('What do I do after a bad hole?', d).kind).toBe('reset')
    expect(parseQuestion('Show me my practice games', d).kind).toBe('games')
    expect(parseQuestion('What should I practice?', d).kind).toBe('practice')
    expect(askCaddy('Pre-shot routine', d).lines?.length).toBe(PRE_SHOT_ROUTINE.length + 1)
  })
})
