// Does not cover: how the page shows these numbers (accuracy.page.render.test.ts), or whether the run itself
// was honest. It only proves the small copy the site imports still matches docs/accuracy.json.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

interface City {
  key: string
  drawn: number
  answered: number
  sameRecord: number
  wrongRecord: number
  classMoreSevere: number
  classMoreSevereMultiRecord: number
  medianMs: number
}

interface Run {
  run: string
  version: string
  rowsPerCity: number
  cities: City[]
  total?: Record<string, number | string | object>
}

const source = JSON.parse(readFileSync(join(webRoot, '..', '..', 'docs', 'accuracy.json'), 'utf8')) as Run
const copy = JSON.parse(readFileSync(join(webRoot, 'src', 'site', 'accuracy', 'accuracyRun.json'), 'utf8')) as Run

const CITY_FIELDS = ['drawn', 'answered', 'sameRecord', 'wrongRecord', 'classMoreSevere', 'classMoreSevereMultiRecord', 'medianMs'] as const

describe('the accuracy copy', () => {
  it('holds only the fields the page uses', () => {
    expect(Object.keys(copy).sort()).toEqual(['cities', 'rowsPerCity', 'run', 'version'])
    for (const city of copy.cities) expect(Object.keys(city).sort()).toEqual(['key', ...CITY_FIELDS].sort())
  })

  it('has the run date, the version and the rows per city of the source', () => {
    expect(copy.run).toBe(source.run)
    expect(copy.version).toBe(source.version)
    expect(copy.rowsPerCity).toBe(source.rowsPerCity)
  })

  it('has the same cities in the same order', () => {
    expect(copy.cities.map((c) => c.key)).toEqual(source.cities.map((c) => c.key))
  })

  it.each(CITY_FIELDS)('matches the source on %s for every city', (field) => {
    expect(copy.cities.map((c) => c[field])).toEqual(source.cities.map((c) => c[field]))
  })

  it('sums, over its cities, to the source total on the fields that add up', () => {
    const total = source.total as Record<string, number> | undefined
    expect(total).toBeDefined()
    for (const field of ['drawn', 'answered', 'sameRecord', 'wrongRecord', 'classMoreSevere'] as const) {
      expect(copy.cities.reduce((sum, c) => sum + c[field], 0)).toBe(total?.[field])
    }
  })
})
