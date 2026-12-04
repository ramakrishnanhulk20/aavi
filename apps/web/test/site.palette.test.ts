// Does not cover: the colours the browser really paints, the colours drawn inside the pipe pictures, or the
// translucent top bar. It reads src/site/site.css as text and checks the token blocks and the contrast pairs.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../src/ui/contrast'

const cssPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'site', 'site.css')
const css = readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

// The text between the braces that follow the first place the selector appears. Token blocks hold no nested braces.
function blockAfter(selector: string, from = 0): string {
  const at = css.indexOf(selector, from)
  if (at === -1) throw new Error(`site.css has no block for ${selector}`)
  const open = css.indexOf('{', at)
  const close = css.indexOf('}', open)
  return css.slice(open + 1, close)
}

function declarations(block: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const m of block.matchAll(/(-{0,2}[a-z][a-z0-9-]*)\s*:\s*([^;]+);/g)) found[m[1] ?? ''] = (m[2] ?? '').trim()
  return found
}

const firstSite = css.search(/^\.site \{/m)
const light = declarations(blockAfter('.site {', firstSite))
const mediaAt = css.indexOf('@media (prefers-color-scheme: dark)')
const darkByDevice = declarations(blockAfter('.site:not([data-theme="light"])', mediaAt))
const darkByChoice = declarations(blockAfter('.site[data-theme="dark"]'))

const PAIRS: ReadonlyArray<readonly [string, string, number]> = [
  ['ink', 'bg', 4.5],
  ['ink', 'panel', 4.5],
  ['ink', 'panel-2', 4.5],
  ['ink-2', 'bg', 4.5],
  ['ink-2', 'panel', 4.5],
  ['ink-2', 'panel-2', 4.5],
  ['btn-ink', 'btn', 4.5],
  ['accent-ink', 'bg', 4.5],
  ['accent-ink', 'accent-tint', 4.5],
  ['accent', 'bg', 3],
  ['lead', 'bg', 3],
  ['grr', 'bg', 3],
  ['unknown', 'bg', 3],
  ['nonlead', 'bg', 3],
  ['lead', 'panel', 4.5],
  ['grr', 'panel', 4.5],
  ['unknown', 'panel', 4.5],
  ['nonlead', 'panel', 4.5],
  ['lead-ink', 'lead-tint', 4.5],
  ['grr-ink', 'grr-tint', 4.5],
  ['unknown-ink', 'unknown-tint', 4.5],
  ['nonlead-ink', 'nonlead-tint', 4.5],
  ['rule', 'bg', 1.2],
  ['ink-2', 'rule', 3],
]

function colour(tokens: Record<string, string>, name: string): string {
  const value = tokens[`--ap-${name}`]
  if (value === undefined) throw new Error(`--ap-${name} is missing`)
  return value
}

describe('the token blocks', () => {
  it('has the three blocks in the order light, dark by device, dark by choice', () => {
    const lightAt = css.search(/^\.site \{/m)
    const deviceAt = css.indexOf('.site:not([data-theme="light"])')
    const choiceAt = css.indexOf('.site[data-theme="dark"]')
    expect(lightAt).toBeGreaterThanOrEqual(0)
    expect(mediaAt).toBeGreaterThan(lightAt)
    expect(deviceAt).toBeGreaterThan(mediaAt)
    expect(choiceAt).toBeGreaterThan(deviceAt)
  })

  it('holds the two dark blocks with identical values', () => {
    expect(Object.keys(darkByDevice).length).toBeGreaterThan(20)
    expect(darkByDevice).toEqual(darkByChoice)
  })

  it('defines every colour token in the light block and in the dark block', () => {
    const names = PAIRS.flat().filter((v): v is string => typeof v === 'string')
    for (const name of new Set(names)) {
      expect(light[`--ap-${name}`], `light ${name}`).toMatch(/^#[0-9A-Fa-f]{6}$/)
      expect(darkByDevice[`--ap-${name}`], `dark ${name}`).toMatch(/^#[0-9A-Fa-f]{6}$/)
    }
  })

  it('declares the colour scheme for each theme', () => {
    expect(light['color-scheme']).toBe('light')
    expect(darkByDevice['color-scheme']).toBe('dark')
  })
})

describe.each([
  ['light', light],
  ['dark', darkByDevice],
] as const)('contrast in the %s theme', (_theme, tokens) => {
  it.each(PAIRS)('%s on %s reaches %s', (fg, bg, min) => {
    const ratio = contrastRatio(colour(tokens, fg), colour(tokens, bg))
    expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(min)
  })
})
