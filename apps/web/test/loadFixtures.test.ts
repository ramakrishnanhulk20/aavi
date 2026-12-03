// Does not cover: a folder with sub-folders, a file the process cannot read, or the pages that call the loader.
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadFixtures } from '../src/ui/loadFixtures'
import { LIVE_DIR } from './helpers/liveFixtures'

const GOOD = ['cities.json', 'count.json', 'lead-detroit-store.json']

const made: string[] = []

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aavi-lab-fixtures-'))
  made.push(dir)
  return dir
}

function raw(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(LIVE_DIR, file), 'utf8')) as Record<string, unknown>
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('loadFixtures', () => {
  it('loads the good files by name, skips the bad ones, and reports the newest saved time', () => {
    const dir = freshDir()
    for (const file of GOOD) copyFileSync(join(LIVE_DIR, file), join(dir, file))
    writeFileSync(join(dir, 'broken.json'), 'this is { not json')
    const { savedAt: _dropped, ...withoutSavedAt } = raw('count.json')
    writeFileSync(join(dir, 'no-saved-at.json'), JSON.stringify(withoutSavedAt))
    writeFileSync(join(dir, 'notes.txt'), JSON.stringify(raw('count.json')))

    const set = loadFixtures(dir)

    expect(set.fixtures.map((f) => f.name)).toEqual(['cities', 'count', 'lead-detroit-store'])
    for (const fixture of set.fixtures) {
      const onDisk = raw(`${fixture.name}.json`)
      expect(fixture.savedAt).toBe(onDisk.savedAt)
      expect(fixture.request).toEqual(onDisk.request)
      expect(fixture.status).toBe(onDisk.status)
      expect(fixture.body).toEqual(onDisk.body)
    }
    const saved = GOOD.map((file) => raw(file).savedAt as string)
    const newest = saved.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a))
    expect(set.newestSavedAt).toBe(newest)
    expect(newest).toBe('2026-12-03T19:12:50.440Z')
  })

  it('gives the empty set for a folder that does not exist', () => {
    const missing = join(freshDir(), 'not-here')
    expect(loadFixtures(missing)).toEqual({ fixtures: [], newestSavedAt: null })
  })

  it('gives the empty set for a folder with no usable file', () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'broken.json'), '')
    expect(loadFixtures(dir)).toEqual({ fixtures: [], newestSavedAt: null })
  })

  describe('skips a file that breaks one rule', () => {
    const broken: [string, (file: Record<string, unknown>) => void][] = [
      ['savedAt is not text', (f) => void (f.savedAt = 5)],
      ['savedAt is not a date', (f) => void (f.savedAt = 'not a date')],
      ['request is missing', (f) => void delete f.request],
      ['request has no path', (f) => void (f.request = { method: 'POST' })],
      ['request has no method', (f) => void (f.request = { path: '/api/lookup' })],
      ['request address is not text', (f) => void (f.request = { method: 'POST', path: '/api/lookup', address: 5 })],
      ['request confirm is not text', (f) => void (f.request = { method: 'POST', path: '/api/lookup', confirm: null })],
      ['status is a decimal', (f) => void (f.status = 200.5)],
      ['status is text', (f) => void (f.status = '200')],
      ['body is missing', (f) => void delete f.body],
      ['retryAfter is a number', (f) => void (f.retryAfter = 30)],
    ]

    it.each(broken)('%s', (_label, change) => {
      const dir = freshDir()
      const file = raw('lead-detroit-store.json')
      change(file)
      writeFileSync(join(dir, 'one.json'), JSON.stringify(file))
      expect(loadFixtures(dir)).toEqual({ fixtures: [], newestSavedAt: null })
    })

    it('keeps a file with a null body and a retryAfter text', () => {
      const dir = freshDir()
      const file = raw('lead-detroit-store.json')
      file.body = null
      file.retryAfter = '30'
      writeFileSync(join(dir, 'one.json'), JSON.stringify(file))
      const set = loadFixtures(dir)
      expect(set.fixtures).toHaveLength(1)
      expect(set.fixtures[0]?.body).toBeNull()
      expect(set.fixtures[0]?.retryAfter).toBe('30')
    })
  })
})
