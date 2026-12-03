const HEX = /^#([0-9a-f]{6})$/i

function channels(hex: string): [number, number, number] {
  const found = HEX.exec(hex)
  if (found === null) throw new Error('contrast: a colour must be # and six hex digits')
  const value = Number.parseInt(found[1] as string, 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function linear(channel: number): number {
  const c = channel / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

// WCAG 2.x relative luminance of an sRGB colour.
export function relativeLuminance(hex: string): number {
  const [r, g, b] = channels(hex)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

// WCAG 2.x contrast ratio, from 1 to 21. The order of the two colours does not matter.
export function contrastRatio(fg: string, bg: string): number {
  const a = relativeLuminance(fg)
  const b = relativeLuminance(bg)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}
