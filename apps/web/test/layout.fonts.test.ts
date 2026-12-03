// Does not cover: what next/font downloads, how the fonts render, or the page metadata in a browser.
// It reads app/layout.tsx as text only.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'layout.tsx'), 'utf8')

function call(name: string): string {
  const start = source.indexOf(`${name}({`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  return source.slice(start, source.indexOf('})', start) + 2)
}

describe('layout fonts', () => {
  it('loads Big Shoulders as the variable font with the optical size axis', () => {
    const text = call('Big_Shoulders')
    expect(text).toMatch(/axes:\s*\['opsz'\]/)
    expect(text).not.toMatch(/weight:\s*\[/)
    expect(text).toMatch(/display:\s*'swap'/)
    expect(text).toMatch(/variable:\s*'--font-big-shoulders'/)
  })

  it('loads Public Sans at its four static weights', () => {
    const text = call('Public_Sans')
    expect(text).toMatch(/weight:\s*\['400',\s*'500',\s*'600',\s*'700'\]/)
    expect(text).toMatch(/display:\s*'swap'/)
    expect(text).toMatch(/variable:\s*'--font-public-sans'/)
  })

  it('loads IBM Plex Mono at its two static weights', () => {
    const text = call('IBM_Plex_Mono')
    expect(text).toMatch(/weight:\s*\['400',\s*'500'\]/)
    expect(text).toMatch(/display:\s*'swap'/)
    expect(text).toMatch(/variable:\s*'--font-plex-mono'/)
  })

  it('imports the fonts from next/font/google and the stylesheet', () => {
    expect(source).toMatch(/from 'next\/font\/google'/)
    expect(source).toMatch(/import '\.\/globals\.css'/)
  })

  it('sets the language, the title, the description and the theme colour of item 14', () => {
    expect(source).toContain('lang="en"')
    expect(source).toContain("'Aavi: is there lead in the pipe to your home?'")
    expect(source).toContain(
      "'Type a US address. Aavi reads the water utility\\'s own public record and shows what it says about the service line to your home, on both sides, with the source and the date.'",
    )
    expect(source).toMatch(/themeColor:\s*'#05070B'/)
  })
})
