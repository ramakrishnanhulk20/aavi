// Does not cover: what a real browser does on a native form submit before the page has loaded its code, or what
// the browser keeps in its own history. It checks the markup the server sends, the source files, and the hand-off
// held in memory, which are the places an address could be written down by this app.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AnswerBody, DataSource } from '../src/client/types'
import { MAX_ADDRESS_CHARS } from '../src/site/addressLimit'
import { clearHandoff, readHandoff, writeHandoff, type MeterHandoff } from '../src/site/guide/handoff'
import { countSentence } from '../src/site/HeroLookup'
import { Homepage, tonightFor } from '../src/site/Homepage'
import { checkPipeHandoff } from '../src/site/TonightPanel'
import type { Screen } from '../src/ui/homeState'
import { readLiveByName } from './helpers/liveFixtures'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }) }))

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const srcRoot = join(webRoot, 'src')

const never = <T>(): Promise<T> => new Promise<T>(() => undefined)
const stubSource: DataSource = { lookup: () => never(), count: () => never(), cities: () => never() }

function sourceFiles(): { path: string; text: string }[] {
  return readdirSync(srcRoot, { recursive: true, encoding: 'utf8' })
    .map((entry) => join(srcRoot, entry))
    .filter((path) => statSync(path).isFile())
    .map((path) => ({ path, text: readFileSync(path, 'utf8') }))
}

const sample: MeterHandoff = {
  matchedAddress: '10062 YOSEMITE ST, DETROIT, MI, 48204',
  sourceKey: 'detroit',
  utility: 'Detroit Water and Sewerage Department (DWSD), City of Detroit',
  recordClass: 'lead',
  recordWords: 'LEAD',
  recordDate: 'The utility publishes no date for this record.',
  sourceUrl: 'https://detroitmi.gov/LSLR',
  lookedUpAt: '2026-12-04T10:00:00.000Z',
}

describe('the home page form', () => {
  const html = renderToStaticMarkup(createElement(Homepage, { source: stubSource }))

  it('is a form, and no element on the page carries a name, so a native submit sends nothing', () => {
    expect(html).toMatch(/<form[\s>]/)
    expect(html.match(/<[a-zA-Z][^>]*\sname=/g)).toBeNull()
  })
})

describe('the browser storage in the source', () => {
  const files = sourceFiles()

  it('never mentions session storage', () => {
    expect(files.filter((file) => file.text.includes('sessionStorage')).map((file) => file.path)).toEqual([])
  })

  it('mentions local storage only in the theme files', () => {
    const found = files
      .filter((file) => file.text.includes('localStorage'))
      .map((file) => file.path.slice(srcRoot.length + 1).split(sep).join('/'))
      .sort()
    expect(found).toEqual(['site/ThemeSwitch.tsx', 'site/themeScript.ts'])
  })
})

describe('the hand-off to the meter page', () => {
  const answer = readLiveByName('lead-detroit-store').body as AnswerBody

  it('comes back as the same object that was written, and is gone once cleared', () => {
    writeHandoff(sample)
    expect(readHandoff()).toBe(sample)
    clearHandoff()
    expect(readHandoff()).toBeNull()
  })

  it('is dropped when the visitor goes on without an answer', () => {
    checkPipeHandoff(answer, '2026-12-04T10:00:00.000Z')
    expect(readHandoff()).not.toBeNull()
    checkPipeHandoff(null, '2026-12-04T10:00:01.000Z')
    expect(readHandoff()).toBeNull()
  })
})

describe('the address length', () => {
  it('matches the longest address the engine accepts', () => {
    const route = readFileSync(join(webRoot, '..', '..', 'packages', 'sources', 'src', 'route.ts'), 'utf8')
    const found = /^const MAX_ADDRESS = (\d+)/m.exec(route)
    expect(found).not.toBeNull()
    expect(MAX_ADDRESS_CHARS).toBe(Number(found?.[1]))
  })
})

describe('the steps for tonight after a changed source', () => {
  it('show with no answer', () => {
    const screen: Screen = {
      kind: 'non-answer',
      state: { state: 'source-changed' },
      request: { id: 1, address: '10062 Yosemite St, Detroit, MI' },
    }
    expect(tonightFor(screen)).toEqual({ answer: null })
  })
})

describe('the live count sentence', () => {
  it('says when the record was read, and leaves the time out when it cannot be read', () => {
    expect(countSentence('Detroit', 16937, '2026-12-04T05:47:29Z')).toBe(
      "Detroit's own record lists 16,937 lead service lines, read live from the utility at 05:47 UTC.",
    )
    expect(countSentence('Detroit', 16937, 'nonsense')).toBe("Detroit's own record lists 16,937 lead service lines.")
  })
})
