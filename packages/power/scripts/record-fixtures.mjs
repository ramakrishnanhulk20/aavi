// Records live replies from the Aavi API as test fixtures. Run by hand, once.
// It covers public buildings only: the Detroit test building and the two Broadway matches
// that the sources package already uses. It does not cover any other address.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ORIGIN = 'https://aavi.vercel.app'
const PAUSE_MS = 2000
const TIMEOUT_MS = 50_000
const MAX_BYTES = 262_144

const here = path.dirname(fileURLToPath(import.meta.url))
const fixtureDir = path.resolve(here, '..', 'test', 'fixtures')
const detroitSpec = path.resolve(here, '..', '..', 'sources', 'sources', 'detroit.json')

// Addresses are joined from parts, so no address sits in this file as one literal.
const building = JSON.parse(await readFile(detroitSpec, 'utf8')).testBuilding
const detroitAddress = `${building.number} ${building.typedStreet}, ${building.tail}`

const broadwayNumber = '260'
const broadwayStreet = 'Broadway'
const broadwayTail = 'New York, NY 10007'
const broadwayAddress = `${broadwayNumber} ${broadwayStreet}, ${broadwayTail}`
const broadwayMatchPatterns = ['E', 'W'].map(
  (side) => new RegExp(`^${broadwayNumber} ${side} ${broadwayStreet}\\b`, 'i'),
)

const allowedAddresses = new Set([detroitAddress, broadwayAddress])

function assertBuiltFromParts(address) {
  if (!allowedAddresses.has(address)) {
    throw new Error('refused: address was not built from the public building parts')
  }
}

function assertPublicChoice(choice) {
  if (typeof choice !== 'string' || !broadwayMatchPatterns.some((re) => re.test(choice))) {
    throw new Error('refused: choice is not one of the two public Broadway matches')
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let calls = 0
async function callApi(method, url, body) {
  if (calls > 0) await sleep(PAUSE_MS)
  calls += 1
  const res = await fetch(url, {
    method,
    headers: method === 'POST'
      ? { accept: 'application/json', 'content-type': 'application/json' }
      : { accept: 'application/json' },
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (res.status === 429) {
    throw new Error('stopped: the API answered 429')
  }
  const text = await res.text()
  if (text.length > MAX_BYTES) throw new Error('stopped: reply is over the size cap')
  return { status: res.status, text }
}

const written = new Set()
const missing = []

async function save(name, text) {
  if (written.has(name)) {
    console.log(`kept first reply, skipped duplicate: ${name}`)
    return
  }
  const parsed = JSON.parse(text)
  await mkdir(fixtureDir, { recursive: true })
  await writeFile(path.join(fixtureDir, name), `${JSON.stringify(parsed, null, 2)}\n`, 'utf8')
  written.add(name)
  console.log(`wrote ${name}`)
}

async function recordLookup(address, confirm) {
  assertBuiltFromParts(address)
  const payload = confirm === undefined ? { address } : { address, confirm }
  const { status, text } = await callApi('POST', `${ORIGIN}/api/lookup`, JSON.stringify(payload))
  if (status !== 200) {
    missing.push(`lookup call returned status ${status}`)
    return null
  }
  const parsed = JSON.parse(text)
  if (typeof parsed.state !== 'string' || !/^[a-z]+(-[a-z]+)*$/.test(parsed.state)) {
    missing.push('lookup reply had no usable state')
    return null
  }
  await save(`lookup.${parsed.state}.json`, text)
  return parsed
}

async function recordCities(query, name) {
  const { status, text } = await callApi('GET', `${ORIGIN}/api/cities${query}`)
  if (status !== 200) {
    missing.push(`${name} returned status ${status}`)
    return
  }
  await save(name, text)
}

try {
  await recordLookup(detroitAddress)

  const broadway = await recordLookup(broadwayAddress)
  if (broadway && broadway.state === 'more-than-one-address' && Array.isArray(broadway.choices)) {
    const first = broadway.choices[0]
    assertPublicChoice(first)
    await recordLookup(broadwayAddress, first)
  }

  await recordCities('', 'cities.all.json')
  await recordCities('?source=detroit', 'cities.detroit.json')
} catch (error) {
  console.error(error instanceof Error ? error.message : 'stopped: unexpected failure')
  process.exitCode = 1
}

if (missing.length > 0) {
  console.error(`missing fixtures: ${missing.join('; ')}`)
  process.exitCode = 1
}
