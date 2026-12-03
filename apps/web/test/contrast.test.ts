// Does not cover: how a browser composites a translucent layer, non-text contrast of borders,
// or whether a component really uses the pair listed here.
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../src/ui/contrast'

// The WCAG 2.x formula, written out here so the table is checked by a second hand.
function channel(value: number): number {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}

function reference(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

// The contrast table of design.md: foreground, background, recorded ratio.
const TABLE: ReadonlyArray<readonly [string, string, number]> = [
  ['#F2F5F8', '#05070B', 18.42],
  ['#C5CEDA', '#05070B', 12.69],
  ['#8A97AB', '#05070B', 6.81],
  ['#7FF3E1', '#05070B', 15.18],
  ['#F2F5F8', '#0A0F18', 17.54],
  ['#C5CEDA', '#0A0F18', 12.07],
  ['#8A97AB', '#0A0F18', 6.48],
  ['#F2F5F8', '#111927', 16.1],
  ['#C5CEDA', '#111927', 11.08],
  ['#8A97AB', '#111927', 5.95],
  ['#FF4766', '#05070B', 6.09],
  ['#FF4766', '#0A0F18', 5.8],
  ['#FF4766', '#111927', 5.32],
  ['#FF9F43', '#05070B', 9.88],
  ['#FF9F43', '#0A0F18', 9.4],
  ['#FF9F43', '#111927', 8.63],
  ['#B8A4FF', '#05070B', 9.4],
  ['#B8A4FF', '#0A0F18', 8.95],
  ['#B8A4FF', '#111927', 8.21],
  ['#A9BCCB', '#05070B', 10.31],
  ['#A9BCCB', '#0A0F18', 9.82],
  ['#A9BCCB', '#111927', 9.01],
  ['#04110F', '#7FF3E1', 14.47],
  ['#04110F', '#A6F8EC', 15.8],
  ['#04110F', '#6BE3D1', 12.39],
  ['#C5CEDA', '#2A3547', 7.78],
  ['#7FF3E1', '#0A0F18', 14.45],
  ['#8A97AB', '#0C1424', 6.22],
  ['#F2F5F8', '#0B101B', 17.38],
  ['#8A97AB', '#0B101B', 6.43],
  ['#F2F5F8', '#0A101A', 17.42],
  ['#C5CEDA', '#0A101A', 11.99],
  ['#8A97AB', '#0A101A', 6.44],
  ['#7FF3E1', '#0A101A', 14.35],
  ['#C5CEDA', '#06080D', 12.61],
  ['#8A97AB', '#06080D', 6.77],
  ['#B8A4FF', '#06080D', 9.34],
  ['#FF4766', '#0C1424', 5.56],
]

describe('contrast table', () => {
  it.each(TABLE)('%s on %s is %s to 1', (fg, bg, recorded) => {
    expect(reference(fg, bg)).toBeCloseTo(recorded, 1)
    expect(Math.abs(reference(fg, bg) - recorded)).toBeLessThanOrEqual(0.005 + 1e-9)
    expect(contrastRatio(fg, bg)).toBeCloseTo(reference(fg, bg), 10)
  })

  it.each(TABLE)('%s on %s passes 4.5 to 1', (fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5)
  })

  it('reads black on white as 21 to 1', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 10)
  })

  it('reads lower-case and upper-case hex the same', () => {
    expect(contrastRatio('#7ff3e1', '#05070b')).toBe(contrastRatio('#7FF3E1', '#05070B'))
  })

  it('refuses a colour that is not six hex digits', () => {
    expect(() => contrastRatio('#FFF', '#000000')).toThrow()
    expect(() => contrastRatio('red', '#000000')).toThrow()
  })
})
