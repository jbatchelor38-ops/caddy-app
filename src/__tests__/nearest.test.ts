import { describe, expect, it } from 'vitest'
import { nearest } from '../platform/voice/nearest'

const RATE = 16000
/** Bursts of sound like speech: each is [from, to, decibels], in seconds. */
function sound(seconds: number, bursts: [number, number, number][]) {
  const out = new Float32Array(seconds * RATE)
  for (let i = 0; i < out.length; i++) out[i] = Math.sin(i * 1.7) * 0.0008
  for (const [a, b, db] of bursts) for (let i = a * RATE; i < b * RATE; i++) out[i] += Math.sin(i * 0.2) * 10 ** (db / 20) * Math.SQRT2
  return out
}
const power = (s: Float32Array, a: number, b: number) => {
  let sum = 0
  for (let i = a * RATE; i < b * RATE; i++) sum += s[i] ** 2
  return 10 * Math.log10(sum / ((b - a) * RATE))
}

describe('the closest voice', () => {
  it('quiets someone farther away, before and after you', () => {
    const heard = sound(6, [[0, 1.8, -34], [2, 3, -20], [3.2, 6, -34]])
    const got = nearest(heard, RATE)!
    expect(power(got.sound, 0.5, 1.5)).toBeLessThan(-55)
    expect(power(got.sound, 2.1, 2.9)).toBeCloseTo(-20, 0)
    expect(power(got.sound, 3.6, 4)).toBeLessThan(-55)
    expect(got.you).toHaveLength(1)
    expect(got.you[0][0]).toBeGreaterThan(1.7)
    expect(got.you[0][1]).toBeLessThan(3.5)
  })
  it('leaves you alone when nobody else is talking', () => expect(nearest(sound(4, [[1, 2, -20], [2.2, 2.9, -25]]), RATE)).toBeUndefined())
  it('leaves a soft voice alone', () => expect(nearest(sound(4, [[1, 2.5, -40]]), RATE)).toBeUndefined())
  it('has nothing to do with silence or a click', () => {
    expect(nearest(new Float32Array(RATE * 3), RATE)).toBeUndefined()
    expect(nearest(sound(3, [[1, 1.03, -5]]), RATE)).toBeUndefined()
    expect(nearest(new Float32Array(10), RATE)).toBeUndefined()
  })
})
