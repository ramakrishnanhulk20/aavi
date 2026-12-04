// Does not cover: the Lab's markup, the client components, or how the stage looks in a browser. It checks the production guard on all three Lab pages, the frame name check, and the token reader.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { notFound } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LabFrame from '../app/lab/frame/page'
import LabPage from '../app/lab/page'
import LabSite from '../app/lab/site/page'
import { readTokens } from '../app/lab/tokens'
import { readLiveLookups } from './helpers/liveFixtures'

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  return { ...real, default: real, readdirSync: vi.fn(real.readdirSync), readFileSync: vi.fn(real.readFileSync) }
})

vi.mock('../app/lab/LabShell', () => ({ LabShell: () => null }))
vi.mock('../app/lab/frame/FrameDriver', () => ({ FrameDriver: () => null }))
vi.mock('../app/lab/site/SiteDriver', () => ({ SiteDriver: () => null }))

const firstLookup = readLiveLookups()[0]?.name ?? ''

const PAGES: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [
  ['/lab', () => LabPage()],
  ['/lab/frame', () => LabFrame({ searchParams: Promise.resolve({ f: firstLookup }) })],
  ['/lab/site', () => LabSite({ searchParams: Promise.resolve({ f: firstLookup }) })],
]

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the first saved lookup', () => {
  it('is on disk, so the frame cases below have a real name to use', () => {
    expect(firstLookup).not.toBe('')
  })
})

describe.each(PAGES)('%s in production', (_route, call) => {
  it('is a not-found page and reads no saved file', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    await expect(call()).rejects.toThrow('NEXT_NOT_FOUND')
    expect(notFound).toHaveBeenCalledTimes(1)
    expect(readdirSync).not.toHaveBeenCalled()
    expect(readFileSync).not.toHaveBeenCalled()
  })
})

describe('/lab in development', () => {
  it('renders, and reads the saved replies from test/fixtures/live', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    await expect(LabPage()).resolves.toBeDefined()
    expect(notFound).not.toHaveBeenCalled()
    const folders = vi.mocked(readdirSync).mock.calls.map(([dir]) => String(dir).replaceAll('\\', '/'))
    expect(folders.some((dir) => dir.endsWith('test/fixtures/live'))).toBe(true)
  })
})

describe('/lab/frame in development', () => {
  it('renders for a saved name', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    await expect(LabFrame({ searchParams: Promise.resolve({ f: firstLookup }) })).resolves.toBeDefined()
    expect(notFound).not.toHaveBeenCalled()
  })

  it('is not-found for a name that climbs out of the folder', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    await expect(LabFrame({ searchParams: Promise.resolve({ f: '../secret' }) })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(notFound).toHaveBeenCalledTimes(1)
  })
})

describe('readTokens', () => {
  const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'globals.css'), 'utf8')

  it('lists night-0 first, with its hex, and the names the Lab sheet needs', () => {
    const tokens = readTokens(css)
    expect(tokens[0]).toEqual({ name: 'night-0', hex: '#05070B' })
    const names = tokens.map((t) => t.name)
    for (const name of ['aavi', 'ink', 'lead', 'grr', 'unknown', 'nonlead']) expect(names, name).toContain(name)
    for (const token of tokens) expect(token.hex, token.name).toMatch(/^#[0-9A-Fa-f]{6}$/)
  })

  it('skips the reset line and any colour outside the theme block', () => {
    const sample = [
      ':root { --color-outside: #123456; }',
      '@theme {',
      '  --color-*: initial;',
      '  --color-one: #AABBCC;',
      '  --font-display: serif;',
      '  --color-two: #010203;',
      '}',
      '.after { --color-after: #FFFFFF; }',
    ].join('\n')
    expect(readTokens(sample)).toEqual([
      { name: 'one', hex: '#AABBCC' },
      { name: 'two', hex: '#010203' },
    ])
  })

  it('returns nothing when there is no theme block', () => {
    expect(readTokens(':root { --color-a: #111111; }')).toEqual([])
  })
})
