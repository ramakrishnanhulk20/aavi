// Feature: site-hero, Property 14: Contrast ratio symmetry and known values
// Does not cover: translucent colours, or the fixed table (contrast.test.ts).
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../src/ui/contrast'

const hex = fc
  .tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
  .map(([r, g, b]) => ({
    text: `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`,
    rgb: [r, g, b] as const,
  }))

// WCAG relative luminance from the three channel numbers, not from the hex text the module parses.
function luminance(rgb: readonly [number, number, number]): number {
  const lin = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
}

describe('Property 14: contrast ratio', () => {
  // **Validates: Requirements 17.4, 17.5**
  it('is symmetric, is 1 for equal colours, and equals the WCAG formula', () => {
    fc.assert(
      fc.property(hex, hex, (a, b) => {
        const la = luminance(a.rgb)
        const lb = luminance(b.rgb)
        const want = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
        expect(contrastRatio(a.text, b.text)).toBeCloseTo(want, 10)
        expect(contrastRatio(a.text, b.text)).toBe(contrastRatio(b.text, a.text))
        expect(contrastRatio(a.text, a.text)).toBe(1)
        expect(contrastRatio(a.text, b.text)).toBeGreaterThanOrEqual(1)
        expect(contrastRatio(a.text, b.text)).toBeLessThanOrEqual(21 + 1e-9)
      }),
      { numRuns: 300 },
    )
  })
})
