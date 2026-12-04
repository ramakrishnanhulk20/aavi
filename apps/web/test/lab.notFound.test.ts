// Does not cover: the Lab's markup, the client components, or how the page looks in a browser. It checks the
// production guard, the frame name check, and that the saved replies are read only in development.
import { readdirSync, readFileSync } from 'node:fs'
import { notFound } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Lab from '../app/lab/page'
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

vi.mock('../app/lab/SiteDriver', () => ({ SiteDriver: () => null }))
// next/font only runs inside the Next.js compiler, so the root that loads the site fonts is stubbed out here.
vi.mock('../src/site/SiteRoot', () => ({ SiteRoot: () => null }))

const firstLookup = readLiveLookups()[0]?.name ?? ''

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the first saved lookup', () => {
  it('is on disk, so the cases below have a real name to use', () => {
    expect(firstLookup).not.toBe('')
  })
})

describe('/lab in production', () => {
  it('is a not-found page and reads no saved file, with or without a saved name', async () => {
    for (const query of [{}, { f: firstLookup }]) {
      vi.clearAllMocks()
      vi.stubEnv('NODE_ENV', 'production')
      await expect(Lab({ searchParams: Promise.resolve(query) })).rejects.toThrow('NEXT_NOT_FOUND')
      expect(notFound).toHaveBeenCalledTimes(1)
      expect(readdirSync).not.toHaveBeenCalled()
      expect(readFileSync).not.toHaveBeenCalled()
    }
  })
})

describe('/lab in development', () => {
  it('renders the live page, and reads the saved replies from test/fixtures/live', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    await expect(Lab({ searchParams: Promise.resolve({}) })).resolves.toBeDefined()
    expect(notFound).not.toHaveBeenCalled()
    const folders = vi.mocked(readdirSync).mock.calls.map(([dir]) => String(dir).replaceAll('\\', '/'))
    expect(folders.some((dir) => dir.endsWith('test/fixtures/live'))).toBe(true)
  })

  it('renders for a saved name', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    await expect(Lab({ searchParams: Promise.resolve({ f: firstLookup }) })).resolves.toBeDefined()
    expect(notFound).not.toHaveBeenCalled()
  })

  it('is not-found for a name that climbs out of the folder', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    await expect(Lab({ searchParams: Promise.resolve({ f: '../secret' }) })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(notFound).toHaveBeenCalledTimes(1)
  })
})
