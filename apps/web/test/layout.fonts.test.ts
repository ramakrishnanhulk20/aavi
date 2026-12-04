// Does not cover: what next/font downloads, how the fonts render, or the page metadata in a browser.
// It reads app/layout.tsx and src/site/fonts.ts as text only.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(join(webRoot, 'app', 'layout.tsx'), 'utf8')
const siteFonts = readFileSync(join(webRoot, 'src', 'site', 'fonts.ts'), 'utf8')

function call(text: string, name: string): string {
  const start = text.indexOf(`${name}({`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  return text.slice(start, text.indexOf('})', start) + 2)
}

describe('layout fonts', () => {
  it('loads IBM Plex Mono at its two static weights', () => {
    const text = call(source, 'IBM_Plex_Mono')
    expect(text).toMatch(/weight:\s*\['400',\s*'500'\]/)
    expect(text).toMatch(/display:\s*'swap'/)
    expect(text).toMatch(/variable:\s*'--font-plex-mono'/)
  })

  it('puts the IBM Plex Mono variable on the html element', () => {
    expect(source).toMatch(/<html[^>]*className=\{plexMono\.variable\}/)
  })

  it('no longer loads Big Shoulders or Public Sans', () => {
    expect(source).not.toMatch(/Big[ _]Shoulders|big-shoulders|bigShoulders/i)
    expect(source).not.toMatch(/Public[ _]Sans|public-sans|publicSans/i)
  })

  it('imports the font from next/font/google and the stylesheet', () => {
    expect(source).toMatch(/from 'next\/font\/google'/)
    expect(source).toMatch(/import '\.\/globals\.css'/)
  })

  it('sets the language, the title, the description and the two theme colours', () => {
    expect(source).toContain('lang="en"')
    expect(source).toContain("'Aavi: is there lead in the pipe to your home?'")
    expect(source).toContain(
      "'Type a US address. Aavi reads the water utility\\'s own public record and shows what it says about the service line to your home, on both sides, with the source and the date.'",
    )
    expect(source).toMatch(/media:\s*'\(prefers-color-scheme: light\)',\s*color:\s*'#FFFFFF'/)
    expect(source).toMatch(/media:\s*'\(prefers-color-scheme: dark\)',\s*color:\s*'#0E1012'/)
  })
})

describe('site fonts', () => {
  it('loads Funnel Display as a variable font on its own variable', () => {
    const text = call(siteFonts, 'Funnel_Display')
    expect(text).toMatch(/weight:\s*'variable'/)
    expect(text).toMatch(/display:\s*'swap'/)
    expect(text).toMatch(/variable:\s*'--font-funnel-display'/)
  })

  it('loads Funnel Sans as a variable font on its own variable', () => {
    const text = call(siteFonts, 'Funnel_Sans')
    expect(text).toMatch(/weight:\s*'variable'/)
    expect(text).toMatch(/display:\s*'swap'/)
    expect(text).toMatch(/variable:\s*'--font-funnel-sans'/)
  })
})
