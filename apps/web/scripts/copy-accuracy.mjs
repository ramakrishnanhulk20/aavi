// Copies the numbers the accuracy page shows out of docs/accuracy.json, the file `npm run accuracy` writes.
// The page imports the small copy, so the site build never reads outside this app's folder.
// Run it again after a new accuracy run: node scripts/copy-accuracy.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SOURCE = fileURLToPath(new URL('../../../docs/accuracy.json', import.meta.url))
const TARGET = fileURLToPath(new URL('../src/site/accuracy/accuracyRun.json', import.meta.url))

const CITY_FIELDS = ['drawn', 'answered', 'sameRecord', 'wrongRecord', 'classMoreSevere', 'classMoreSevereMultiRecord', 'medianMs']

function whole(value, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`${label} is not a whole number in ${SOURCE}`)
  }
  return value
}

const full = JSON.parse(readFileSync(SOURCE, 'utf8'))
if (typeof full.run !== 'string' || Number.isNaN(Date.parse(full.run))) throw new Error('run is not a date')
if (typeof full.version !== 'string') throw new Error('version is not text')
if (!Array.isArray(full.cities) || full.cities.length === 0) throw new Error('cities is not a list')

const cities = full.cities.map((city) => {
  if (typeof city.key !== 'string' || city.key === '') throw new Error('a city has no key')
  const copy = { key: city.key }
  for (const field of CITY_FIELDS) copy[field] = whole(city[field], `${city.key}.${field}`)
  return copy
})

const copy = { run: full.run, version: full.version, rowsPerCity: whole(full.rowsPerCity, 'rowsPerCity'), cities }
writeFileSync(TARGET, `${JSON.stringify(copy, null, 2)}\n`)
console.log(`wrote ${cities.length} cities to ${TARGET}`)
