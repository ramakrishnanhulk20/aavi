// Covers the generated City_Key list only. It does not check that the keys work against the live API or that the Bundle holds them.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CITY_KEYS } from '../src/cityKeys.ts'

const powerDir = fileURLToPath(new URL('..', import.meta.url))
const sourcesDir = fileURLToPath(new URL('../../sources/sources/', import.meta.url))

function registry(): { key: string; order: number }[] {
  return readdirSync(sourcesDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(sourcesDir, f), 'utf8')))
}

describe('CITY_KEYS', () => {
  it('equals a fresh generation', () => {
    const dir = mkdtempSync(join(tmpdir(), 'citykeys-'))
    try {
      const out = join(dir, 'cityKeys.ts')
      execFileSync(process.execPath, [join(powerDir, 'scripts', 'gen-city-keys.mjs'), '--out', out])
      const fresh = readFileSync(out, 'utf8')
      const committed = readFileSync(join(powerDir, 'src', 'cityKeys.ts'), 'utf8')
      expect(fresh).toBe(committed)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('has ten keys in registry order', () => {
    expect(CITY_KEYS).toEqual([
      'detroit',
      'denver',
      'philadelphia',
      'dallas',
      'stlouis',
      'dc',
      'akron',
      'nys',
      'pittsburgh',
      'norfolk',
    ])
  })

  it('equals the key set of the city files', () => {
    const files = registry()
    expect(files).toHaveLength(10)
    expect([...CITY_KEYS].sort()).toEqual(files.map((c) => c.key).sort())
    expect([...CITY_KEYS]).toEqual([...files].sort((a, b) => a.order - b.order).map((c) => c.key))
  })
})
