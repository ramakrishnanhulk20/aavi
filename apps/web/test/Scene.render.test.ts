// Does not cover: how a browser paints the scene, the animations, or the camera that moves the view.
// It reads static markup only. Every expected number is typed here from the brief, not read from the component.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Grain } from '../src/ui/Grain'
import { MOTIF_PATH } from '../src/ui/Motif'
import { PULSE_D, Scene, SEG_HOME_D, SEG_UTILITY_D } from '../src/ui/Scene'
import { makeStars } from '../src/ui/stars'

const VIEW_BOX = '120 340 960 540'
const ASPECT = 'xMidYMid slice'

function render(reducedMotion: boolean): string {
  return renderToStaticMarkup(createElement(Scene, { viewBox: VIEW_BOX, preserveAspectRatio: ASPECT, reducedMotion }))
}

function openTags(markup: string, name: string): string[] {
  return markup.match(new RegExp(`<${name}(?=[\\s/>])[^>]*>`, 'g')) ?? []
}

function attr(tag: string, name: string): string | null {
  const found = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)
  return found === null ? null : (found[1] ?? null)
}

function byId(markup: string, id: string): string {
  const found = new RegExp(`<[a-zA-Z]+[^>]*\\sid="${id}"[^>]*>`).exec(markup)
  if (found === null) throw new Error(`no element with id ${id}`)
  return found[0]
}

// Groups, gradients, patterns and filters in the scene never nest their own kind, so the first close tag is theirs.
function inner(markup: string, name: string, id: string): string {
  const open = byId(markup, id)
  const from = markup.indexOf(open) + open.length
  return markup.slice(from, markup.indexOf(`</${name}>`, from))
}

function expectAttrs(tag: string, expected: Record<string, string>): void {
  for (const [name, value] of Object.entries(expected)) expect(attr(tag, name), `${name} in ${tag}`).toBe(value)
}

function unescapeHtml(text: string): string {
  return text
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
}

const html = render(false)

const ORDER = [
  'sky', 'stars', 'backlight', 'skyline', 'ground', 'house', 'soil', 'basement', 'property-line', 'curb-box',
  'main', 'pipe', 'pulse', 'overlay-utility', 'overlay-home', 'glow-utility', 'glow-home', 'fx-utility', 'fx-home',
  'curb-stop', 'labels',
]

describe('Scene frame', () => {
  it('wraps the svg and the ghost canvas in the scene box', () => {
    expect(html.startsWith('<div class="scene-box">')).toBe(true)
    expect(html.endsWith('</div>')).toBe(true)
  })

  it('hides the svg from readers and carries the view it was given', () => {
    const svg = openTags(html, 'svg')[0] ?? ''
    expectAttrs(svg, {
      class: 'scene',
      viewBox: VIEW_BOX,
      preserveAspectRatio: ASPECT,
      'aria-hidden': 'true',
      focusable: 'false',
    })
  })

  it('hides the canvas from readers', () => {
    expectAttrs(openTags(html, 'canvas')[0] ?? '', { class: 'ghost-canvas', 'aria-hidden': 'true' })
  })

  it('draws the layers in the brief order', () => {
    const positions = ORDER.map((id) => html.indexOf(`id="${id}"`))
    positions.forEach((p, i) => expect(p, ORDER[i]).toBeGreaterThanOrEqual(0))
    positions.slice(1).forEach((p, i) => expect(p, ORDER[i + 1]).toBeGreaterThan(positions[i] ?? 0))
  })

  it('exports the three pipe paths of the brief', () => {
    expect(SEG_UTILITY_D).toBe('M 338 800 C 430 800 450 770 540 770 L 820 770')
    expect(SEG_HOME_D).toBe('M 820 770 L 900 770 C 935 770 940 740 975 740 L 1030 740 L 1030 600')
    expect(PULSE_D).toBe('M 338 800 C 430 800 450 770 540 770 L 900 770 C 935 770 940 740 975 740 L 1030 740 L 1030 600')
  })
})

describe('Scene defs', () => {
  it('holds the sky gradient', () => {
    expectAttrs(byId(html, 'sky-gradient'), { gradientUnits: 'userSpaceOnUse', x1: '0', y1: '-600', x2: '0', y2: '640' })
    const stops = openTags(inner(html, 'linearGradient', 'sky-gradient'), 'stop')
    expect(stops).toHaveLength(2)
    expectAttrs(stops[0] ?? '', { offset: '0', style: 'stop-color:var(--color-night-0)' })
    expectAttrs(stops[1] ?? '', { offset: '1', 'stop-color': '#0C1424' })
  })

  it('holds the faint backlight gradient', () => {
    const stops = openTags(inner(html, 'radialGradient', 'backlight-gradient'), 'stop')
    expect(stops).toHaveLength(2)
    expectAttrs(stops[0] ?? '', { offset: '0', style: 'stop-color:var(--color-aavi)', 'stop-opacity': '0.12' })
    expectAttrs(stops[1] ?? '', { offset: '1', style: 'stop-color:var(--color-aavi)', 'stop-opacity': '0' })
  })

  it('holds the soil hatch pattern', () => {
    expectAttrs(byId(html, 'soil-hatch'), { width: '14', height: '14', patternUnits: 'userSpaceOnUse' })
    const line = openTags(inner(html, 'pattern', 'soil-hatch'), 'path')[0] ?? ''
    expectAttrs(line, { d: 'M0 14 L14 0', stroke: '#FFFFFF', 'stroke-opacity': '0.035', 'stroke-width': '1' })
  })

  it('holds the two filters', () => {
    expectAttrs(byId(html, 'pulse-glow'), { x: '-20%', y: '-20%', width: '140%', height: '140%' })
    const pulseBody = inner(html, 'filter', 'pulse-glow')
    expectAttrs(openTags(pulseBody, 'feGaussianBlur')[0] ?? '', { stdDeviation: '4', result: 'blur' })
    const nodes = openTags(pulseBody, 'feMergeNode')
    expect(nodes.map((n) => attr(n, 'in'))).toEqual(['blur', 'SourceGraphic'])

    expectAttrs(byId(html, 'glow-blur'), { x: '-20%', y: '-50%', width: '140%', height: '200%' })
    expectAttrs(openTags(inner(html, 'filter', 'glow-blur'), 'feGaussianBlur')[0] ?? '', { stdDeviation: '7' })
  })
})

describe('Scene sky and stars', () => {
  it('fills the sky with the gradient and fades it in', () => {
    expectAttrs(byId(html, 'sky'), { class: 'scene-fade' })
    const rect = openTags(inner(html, 'g', 'sky'), 'rect')[0] ?? ''
    expectAttrs(rect, { x: '-200', y: '-600', width: '2000', height: '2000', fill: 'url(#sky-gradient)' })
  })

  it('draws 24 stars from the star list', () => {
    const circles = openTags(inner(html, 'g', 'stars'), 'circle')
    expect(circles).toHaveLength(24)
    makeStars().forEach((s, i) => {
      expectAttrs(circles[i] ?? '', {
        cx: String(s.x),
        cy: String(s.y),
        r: String(s.r),
        opacity: String(s.opacity),
        style: 'fill:var(--color-ink)',
      })
    })
  })

  it('twinkles six stars when motion is allowed', () => {
    const animates = openTags(html, 'animate')
    expect(animates).toHaveLength(6)
    const twinklers = makeStars().filter((s) => s.twinkleSeconds !== null)
    twinklers.forEach((s, i) => {
      expectAttrs(animates[i] ?? '', {
        attributeName: 'opacity',
        values: `${s.opacity};0.1;${s.opacity}`,
        keyTimes: '0;0.5;1',
        calcMode: 'spline',
        keySplines: '0.42 0 0.58 1;0.42 0 0.58 1',
        dur: `${s.twinkleSeconds}s`,
        repeatCount: 'indefinite',
      })
    })
  })

  it('twinkles none when reduced motion is on, and still draws all 24', () => {
    const still = render(true)
    expect(openTags(still, 'animate')).toHaveLength(0)
    expect(openTags(inner(still, 'g', 'stars'), 'circle')).toHaveLength(24)
  })

  it('puts the faint backlight circle behind the skyline', () => {
    const circle = openTags(inner(html, 'g', 'backlight'), 'circle')[0] ?? ''
    expectAttrs(circle, { id: 'backlight-circle', cx: '1130', cy: '380', r: '520', fill: 'url(#backlight-gradient)' })
  })
})

describe('Scene skyline and ground', () => {
  const HEIGHTS = [70, 110, 85, 140, 95, 60, 120, 100, 75, 130, 90, 65, 115, 80]
  const body = inner(html, 'g', 'skyline')

  it('fades the skyline in', () => {
    expectAttrs(byId(html, 'skyline'), { class: 'scene-fade' })
  })

  it('draws 14 blocks, each standing on the line at 640', () => {
    const rects = openTags(body, 'rect')
    const blocks = rects.slice(0, 14)
    expect(blocks.every((b) => attr(b, 'fill') === '#0B1220')).toBe(true)
    HEIGHTS.forEach((h, i) => {
      expectAttrs(blocks[i] ?? '', { x: String(-200 + 140 * i), y: String(640 - h), width: '140', height: String(h) })
    })
  })

  it('draws the water tower', () => {
    const tank = openTags(body, 'rect')[14] ?? ''
    expectAttrs(tank, { x: '262', y: '420', width: '68', height: '52', rx: '6', fill: '#0E1628' })
    expectAttrs(openTags(body, 'polygon')[0] ?? '', { points: '256,420 296,394 336,420', fill: '#0E1628' })
    const legs = openTags(body, 'line')
    expect(legs).toHaveLength(2)
    expectAttrs(legs[0] ?? '', { x1: '268', y1: '472', x2: '258', y2: '640', stroke: '#0E1628', 'stroke-width': '4' })
    expectAttrs(legs[1] ?? '', { x1: '324', y1: '472', x2: '334', y2: '640', stroke: '#0E1628', 'stroke-width': '4' })
    expectAttrs(openTags(body, 'path')[0] ?? '', {
      d: 'M266.3 500 L331.6 600 M325.7 500 L260.4 600',
      stroke: '#0E1628',
      'stroke-width': '3',
      fill: 'none',
    })
  })

  it('lays the street, the pavement and the lawn', () => {
    const rects = openTags(inner(html, 'g', 'ground'), 'rect')
    expect(rects).toHaveLength(3)
    expectAttrs(rects[0] ?? '', { x: '-200', y: '640', width: '960', height: '24', style: 'fill:var(--color-night-1)' })
    expectAttrs(rects[1] ?? '', { x: '760', y: '634', width: '140', height: '30', fill: '#151E2B' })
    expectAttrs(rects[2] ?? '', { x: '900', y: '640', width: '900', height: '24', fill: '#0B1411' })
  })
})

describe('Scene house', () => {
  const OUTLINE = { stroke: '#1C2738', 'stroke-width': '1.5' }
  const tags = [...inner(html, 'g', 'house').matchAll(/<(rect|polygon)(?=[\s/>])[^>]*>/g)].map((m) => m[0])

  it('draws nine parts in the brief order', () => {
    expect(tags).toHaveLength(9)
    expectAttrs(tags[0] ?? '', { x: '1210', y: '345', width: '26', height: '55', fill: '#0D1420', ...OUTLINE })
    expectAttrs(tags[1] ?? '', { x: '960', y: '430', width: '320', height: '210', fill: '#0D1420', ...OUTLINE })
    expectAttrs(tags[2] ?? '', { points: '940,430 1120,318 1300,430', fill: '#0A1019', ...OUTLINE })
    expectAttrs(tags[3] ?? '', { x: '1000', y: '520', width: '56', height: '64', fill: '#0A1019', ...OUTLINE })
    expectAttrs(tags[4] ?? '', { x: '1184', y: '520', width: '56', height: '64', fill: '#0A1019', ...OUTLINE })
    expectAttrs(tags[5] ?? '', { x: '1094', y: '452', width: '52', height: '46', fill: '#0A1019', ...OUTLINE })
    expectAttrs(tags[7] ?? '', { x: '1108', y: '560', width: '40', height: '80', fill: '#111A28' })
    expectAttrs(tags[8] ?? '', { x: '1096', y: '636', width: '64', height: '4', fill: '#1C2738' })
  })

  it('lights the upstairs window from nothing, in the aavi colour', () => {
    expectAttrs(tags[6] ?? '', {
      id: 'win-up',
      class: 'win-up',
      x: '1094',
      y: '452',
      width: '52',
      height: '46',
      'fill-opacity': '0',
      style: 'fill:var(--color-aavi)',
    })
  })
})

describe('Scene below ground', () => {
  it('fills the soil, then lays the hatch over it', () => {
    const rects = openTags(inner(html, 'g', 'soil'), 'rect')
    expect(rects).toHaveLength(2)
    expectAttrs(rects[0] ?? '', { x: '-200', y: '664', width: '2000', height: '736', fill: '#070A10' })
    expectAttrs(rects[1] ?? '', { x: '-200', y: '664', width: '2000', height: '736', fill: 'url(#soil-hatch)' })
  })

  it('draws the dashed basement and the meter', () => {
    const rects = openTags(inner(html, 'g', 'basement'), 'rect')
    expect(rects).toHaveLength(2)
    expectAttrs(rects[0] ?? '', {
      x: '960',
      y: '664',
      width: '320',
      height: '140',
      fill: '#080C13',
      stroke: '#1C2738',
      'stroke-width': '1.5',
      'stroke-dasharray': '4 4',
    })
    expectAttrs(rects[1] ?? '', {
      id: 'meter',
      x: '1000',
      y: '730',
      width: '28',
      height: '20',
      fill: 'none',
      'stroke-width': '1.5',
      style: 'stroke:var(--color-ink-3)',
    })
  })

  it('draws the property line and the curb box line', () => {
    const property = openTags(inner(html, 'g', 'property-line'), 'line')[0] ?? ''
    expectAttrs(property, {
      x1: '820',
      y1: '600',
      x2: '820',
      y2: '980',
      stroke: '#FFFFFF',
      'stroke-opacity': '0.15',
      'stroke-width': '1',
      'stroke-dasharray': '6 6',
    })
    const box = openTags(inner(html, 'g', 'curb-box'), 'line')[0] ?? ''
    expectAttrs(box, {
      x1: '820',
      y1: '770',
      x2: '820',
      y2: '640',
      'stroke-width': '1',
      'stroke-opacity': '0.6',
      'stroke-dasharray': '3 4',
      style: 'stroke:var(--color-ink-3)',
    })
  })

  it('draws the water main as two circles', () => {
    const circles = openTags(inner(html, 'g', 'main'), 'circle')
    expect(circles).toHaveLength(2)
    expectAttrs(circles[0] ?? '', {
      cx: '300',
      cy: '800',
      r: '38',
      stroke: '#2A3547',
      'stroke-width': '3',
      style: 'fill:var(--color-night-1)',
    })
    expectAttrs(circles[1] ?? '', { cx: '300', cy: '800', r: '30', 'fill-opacity': '0.15', style: 'fill:var(--color-aavi)' })
  })
})

describe('Scene pipe', () => {
  const PIPE = { fill: 'none', stroke: '#1A2433', 'stroke-width': '10', 'stroke-linecap': 'round', pathLength: '1000' }

  it('draws the two resting segments', () => {
    const pipe = inner(html, 'g', 'pipe')
    const paths = openTags(pipe, 'path')
    expect(paths).toHaveLength(3)
    expectAttrs(byId(pipe, 'seg-utility'), { ...PIPE, d: 'M 338 800 C 430 800 450 770 540 770 L 820 770' })
    expectAttrs(byId(pipe, 'seg-home'), {
      ...PIPE,
      d: 'M 820 770 L 900 770 C 935 770 940 740 975 740 L 1030 740 L 1030 600',
    })
    expect(paths[0]).toBe(byId(pipe, 'seg-utility'))
    expect(paths[1]).toBe(byId(pipe, 'seg-home'))
  })

  it('draws the tap glyph after the segments', () => {
    const glyph = openTags(inner(html, 'g', 'pipe'), 'path')[2] ?? ''
    expectAttrs(glyph, {
      d: 'M1030 600 L1030 590 L1046 590 L1046 596',
      fill: 'none',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      style: 'stroke:var(--color-ink-3)',
    })
  })

  it('draws the dimmable pulse as a short dash with a glow', () => {
    expectAttrs(byId(html, 'pulse'), { filter: 'url(#pulse-glow)' })
    const path = byId(inner(html, 'g', 'pulse'), 'pulse-path')
    expectAttrs(path, {
      d: 'M 338 800 C 430 800 450 770 540 770 L 900 770 C 935 770 940 740 975 740 L 1030 740 L 1030 600',
      pathLength: '1000',
      fill: 'none',
      'stroke-width': '6',
      'stroke-linecap': 'round',
      'stroke-dasharray': '28 1000',
      'stroke-dashoffset': '1028',
      opacity: '0.7',
      style: 'stroke:var(--color-aavi)',
    })
  })
})

describe('Scene camera paths', () => {
  const UTILITY = 'M 338 800 C 430 800 450 770 540 770 L 820 770'
  const HOME = 'M 820 770 L 900 770 C 935 770 940 740 975 740 L 1030 740 L 1030 600'
  const BLANK = { fill: 'none', stroke: 'none' }

  it('puts six bare paths directly under the svg, after the pulse group and before the curb stop', () => {
    const afterPulse = html.indexOf('</g>', html.indexOf('id="pulse"')) + 4
    const run = html.slice(afterPulse, html.indexOf('<g id="curb-stop"'))
    expect(run).not.toContain('<g')
    expect(openTags(run, 'path').map((p) => attr(p, 'id'))).toEqual([
      'overlay-utility',
      'overlay-home',
      'glow-utility',
      'glow-home',
      'fx-utility',
      'fx-home',
    ])
  })

  it('draws the overlays at width 8 on the 1000 scale', () => {
    const round = { ...BLANK, 'stroke-width': '8', 'stroke-linecap': 'round', pathLength: '1000' }
    expectAttrs(byId(html, 'overlay-utility'), { ...round, d: UTILITY })
    expectAttrs(byId(html, 'overlay-home'), { ...round, d: HOME })
  })

  it('draws the glows at width 16 with the blur filter', () => {
    const glow = { ...BLANK, 'stroke-width': '16', 'stroke-linecap': 'round', pathLength: '1000', filter: 'url(#glow-blur)' }
    expectAttrs(byId(html, 'glow-utility'), { ...glow, d: UTILITY })
    expectAttrs(byId(html, 'glow-home'), { ...glow, d: HOME })
  })

  it('draws the fx paths in world units, with butt caps and no path length', () => {
    const fx = { ...BLANK, 'stroke-width': '8', 'stroke-linecap': 'butt' }
    for (const [id, d] of [['fx-utility', UTILITY], ['fx-home', HOME]] as const) {
      const tag = byId(html, id)
      expectAttrs(tag, { ...fx, d })
      expect(attr(tag, 'pathLength')).toBeNull()
    }
  })
})

describe('Scene curb stop and labels', () => {
  it('places the valve mark on the curb stop', () => {
    expectAttrs(byId(html, 'curb-stop'), { transform: 'translate(806 762) scale(1.1667 1.1429)' })
    const path = openTags(inner(html, 'g', 'curb-stop'), 'path')[0] ?? ''
    expectAttrs(path, { d: MOTIF_PATH, style: 'fill:var(--color-ink)' })
  })

  it('writes the five labels, centred, at the brief positions', () => {
    expectAttrs(byId(html, 'labels'), { class: 'scene-labels' })
    const texts = [...inner(html, 'g', 'labels').matchAll(/<text([^>]*)>([^<]*)<\/text>/g)].map((m) => ({
      tag: `<text${m[1] ?? ''}>`,
      words: m[2] ?? '',
    }))
    expect(texts.map((t) => t.words)).toEqual([
      'WATER MAIN',
      'UTILITY SIDE',
      'HOME SIDE',
      'CURB STOP',
      'WHERE OWNERSHIP CHANGES',
    ])
    const places: Array<[string, string]> = [['300', '862'], ['600', '745'], ['900', '728'], ['820', '812'], ['820', '830']]
    places.forEach(([x, y], i) => {
      expectAttrs(texts[i]?.tag ?? '', { x, y, 'text-anchor': 'middle' })
    })
  })
})

describe('Grain', () => {
  const grain = renderToStaticMarkup(createElement(Grain))
  const tag = openTags(grain, 'div')[0] ?? ''

  it('is hidden from readers and carries the grain class', () => {
    expectAttrs(tag, { 'aria-hidden': 'true', class: 'grain-layer' })
  })

  it('paints a fractal noise tile at the brief settings', () => {
    const style = unescapeHtml(attr(tag, 'style') ?? '')
    expect(style).toContain('background-image:url("data:image/svg+xml;utf8,<svg')
    expect(style).toContain("baseFrequency='0.9'")
    expect(style).toContain("numOctaves='2'")
    expect(style).toContain("type='fractalNoise'")
  })
})
