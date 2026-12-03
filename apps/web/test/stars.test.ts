// Does not cover: how a star is drawn or animated. It checks the list the scene draws from.
// The expected list comes from a second mulberry32 written in this test and seeded with 7.
import { describe, expect, it } from 'vitest'
import { makeStars } from '../src/ui/stars'
import { mulberry32 } from './helpers/seeded'

describe('makeStars', () => {
  const stars = makeStars()

  it('places 24 stars', () => {
    expect(stars).toHaveLength(24)
  })

  it('keeps every star inside the sky, small and faint', () => {
    for (const s of stars) {
      expect(s.x).toBeGreaterThanOrEqual(-200)
      expect(s.x).toBeLessThanOrEqual(1800)
      expect(s.y).toBeGreaterThanOrEqual(-500)
      expect(s.y).toBeLessThanOrEqual(380)
      expect(s.r).toBeGreaterThanOrEqual(0.8)
      expect(s.r).toBeLessThanOrEqual(1.6)
      expect(s.opacity).toBeGreaterThanOrEqual(0.15)
      expect(s.opacity).toBeLessThanOrEqual(0.45)
    }
  })

  it('gives the same list on every call', () => {
    expect(makeStars()).toEqual(stars)
  })

  it('draws x, y, radius and opacity for each star, in that order, from mulberry32 seeded with 7', () => {
    const random = mulberry32(7)
    const expected = Array.from({ length: 24 }, () => ({
      x: -200 + random() * 2000,
      y: -500 + random() * 880,
      r: 0.8 + random() * 0.8,
      opacity: 0.15 + random() * 0.3,
    }))
    stars.forEach((s, i) => {
      const e = expected[i] as { x: number; y: number; r: number; opacity: number }
      expect(s.x).toBeCloseTo(e.x, 1)
      expect(s.y).toBeCloseTo(e.y, 1)
      expect(s.r).toBeCloseTo(e.r, 2)
      expect(s.opacity).toBeCloseTo(e.opacity, 2)
    })
  })

  it('marks six stars as twinklers, each with a period of 3 to 6 seconds', () => {
    const twinklers = stars.filter((s) => s.twinkleSeconds !== null)
    expect(twinklers).toHaveLength(6)
    for (const s of twinklers) {
      expect(s.twinkleSeconds).toBeGreaterThanOrEqual(3)
      expect(s.twinkleSeconds).toBeLessThanOrEqual(6)
    }
    expect(stars.filter((s) => s.twinkleSeconds === null)).toHaveLength(18)
  })
})
