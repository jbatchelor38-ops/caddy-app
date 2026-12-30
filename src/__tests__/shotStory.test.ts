import { describe, expect, it } from 'vitest'
import { shotStory, tellsShots } from '../domain/shotStory'
import { readTold } from '../domain/spoken'
import type { Club } from '../domain/types'

const bag: Club[] = ([['Driver', 230], ['7 Iron', 150], ['Sand Wedge', 80]] as const).map(([name, carry], i) => ({ id: `c${i}`, name, carry, enabled: true }))
const tracked = [{ club: 'Driver' }, { club: '7 Iron' }]
/** Shot number (or its kind) and what was heard, for each piece. */
const read = (text: string) => shotStory(text, bag, tracked).map((p) => `${p.shot !== undefined ? p.shot + 1 : (p.kind ?? '-')}:${p.tags.join('+')}`).join(' ')

describe('a note about more than one shot', () => {
  it.each([
    ['sliced my drive into the trees then chunked my second shot', '1:right+trees 2:fat'],
    ['I chunked my tee shot and bladed my second shot over the green', '1:fat 2:thin+long'],
    ['my drive was great but I topped my second', '1:good 2:topped'],
    ['hit driver right and then chunked my seven iron', '1:right 2:fat'],
    ['sliced my drive chunked my second', '1:right 2:fat'],
    ['my tee shot was perfect my second shot I chunked', '1:good 2:fat'],
    ['my drive I topped my second shot I pured', '1:topped 2:good'],
    ['the tee shot was topped the second shot was great', '1:topped 2:good'],
    ['driver went right seven iron came up short', '1:right 2:short'],
    ['good drive but chunked it', '1:good 2:fat'],
    ['I topped my drive and my second shot', '1:topped 2:topped'],
    ['my drive and second shot were both thin', '1:thin 2:thin'],
    ['off the tee I pulled it left and on my second I caught it thin', '1:left 2:thin'],
    ['first shot was a slice and it kicked left behind a tree second shot I punched out', '1:left+trees 2:'],
    ['chunked it but my drive was great', '-:fat 1:good'],
    ['chunked my third shot and my second shot was good', 'approach:fat 2:good'],
    ['hit a good drive but shanked the approach', '1:good 2:shank'],
  ])('%s', (text, want) => {
    expect(read(text)).toBe(want)
    expect(readTold(text, { bag, par: () => 4 })?.kind).toBe('note')
  })

  it('stays one note when it is about one shot', () => {
    for (const t of ['my second shot was better than my drive', 'swung too hard and sliced my drive', 'sliced my drive and should have hit the seven iron', 'smoked my drive and then it rolled into the first cut', 'wind got it']) expect(shotStory(t, bag, tracked), t).toHaveLength(1)
  })

  it('keeps the shots when a score comes with them, and not otherwise', () => {
    const t = 'chunked my second shot and made a six with two putts'
    expect(readTold(t, { bag, par: () => 4 })).toMatchObject({ kind: 'score', score: { strokes: 6, putts: 2 } })
    expect(tellsShots(t, bag)).toBe(true)
    expect(tellsShots('I made a five with two putts and missed the fairway right', bag)).toBe(false)
  })

  it('leaves questions alone', () => {
    for (const t of ['what should I hit for my second shot', 'how far was my drive']) expect(readTold(t, { bag })).toBeUndefined()
  })
})
