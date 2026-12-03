// Does not cover: how Tailwind compiles the file, what a browser paints, or colours written in components.
// It reads app/globals.css as text only.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'globals.css'), 'utf8')

function themeBlock(): string {
  const start = css.indexOf('@theme')
  expect(start).toBeGreaterThanOrEqual(0)
  const open = css.indexOf('{', start)
  const close = css.indexOf('\n}', open)
  return css.slice(open + 1, close)
}

// Item 4 of the brief.
const TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['--color-night-0', '#05070B'],
  ['--color-night-1', '#0A0F18'],
  ['--color-night-2', '#111927'],
  ['--color-rule', '#223047'],
  ['--color-ink', '#F2F5F8'],
  ['--color-ink-2', '#C5CEDA'],
  ['--color-ink-3', '#8A97AB'],
  ['--color-aavi', '#7FF3E1'],
  ['--color-aavi-ink', '#04110F'],
  ['--color-lead', '#FF4766'],
  ['--color-grr', '#FF9F43'],
  ['--color-unknown', '#B8A4FF'],
  ['--color-nonlead', '#A9BCCB'],
]

// The literal colours the brief gives for interaction states (item 8).
const BRIEF_LITERALS = ['#A6F8EC', '#6BE3D1', '#2A3547']

describe('globals.css tokens', () => {
  it('imports Tailwind', () => {
    expect(css).toMatch(/^@import\s+["']tailwindcss["'];/m)
  })

  it.each(TOKENS)('defines %s as %s in the @theme block', (name, value) => {
    const found = new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})\\s*;`).exec(themeBlock())
    expect(found?.[1]?.toUpperCase()).toBe(value)
  })

  it('defines the poster ease', () => {
    expect(themeBlock()).toMatch(/--ease-poster:\s*cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s*;/)
  })

  it('registers the three font families', () => {
    const theme = themeBlock()
    expect(theme).toMatch(/--font-display:\s*var\(--font-big-shoulders\)/)
    expect(theme).toMatch(/--font-body:\s*var\(--font-public-sans\)/)
    expect(theme).toMatch(/--font-mono:\s*var\(--font-plex-mono\)/)
  })

  it('writes no hex colour outside the tokens and the literals the brief names', () => {
    const allowed = new Set([...TOKENS.map(([, v]) => v), ...BRIEF_LITERALS])
    const seen = (css.match(/#[0-9A-Fa-f]{3,8}\b/g) ?? []).map((h) => h.toUpperCase())
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.filter((h) => !allowed.has(h))).toEqual([])
  })

  it('writes each token hex once, in the theme, so components can only reach it by name', () => {
    for (const [, value] of TOKENS) {
      const count = (css.toUpperCase().match(new RegExp(value, 'g')) ?? []).length
      expect(count, value).toBe(1)
    }
  })

  it('sets the page colours, the selection and the focus outline', () => {
    expect(css).toMatch(/background(-color)?:\s*var\(--color-night-0\)/)
    expect(css).toMatch(/color:\s*var\(--color-ink-2\)/)
    expect(css).toMatch(/::selection\s*\{[^}]*color-mix\(in srgb, var\(--color-aavi\) 30%, transparent\)/)
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-aavi\);[^}]*outline-offset:\s*3px/)
  })

  it('holds the unknown flicker keyframes of item 12', () => {
    const block = /@keyframes unknown-flicker\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
    const stops = [...block.matchAll(/(\d+)%\s*\{\s*opacity:\s*([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])
    expect(stops).toEqual([
      [0, 1],
      [8, 0.25],
      [12, 0.9],
      [18, 0.3],
      [24, 1],
      [70, 1],
      [74, 0.45],
      [78, 1],
      [100, 1],
    ])
  })

  it('never uses a pill radius', () => {
    expect(css).not.toMatch(/border-radius:\s*(9999px|999px|50%|100px)/)
  })
})
