// Records live replies of the site into test/fixtures/live, for the tests and the lab.
// Usage: node apps/web/scripts/save-fixtures.mjs [origin]
// Every address it sends is a public building, or one that does not exist, listed in fixture-entries.json.
import { mkdir, writeFile as writeToDisk } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

export const DEFAULT_ORIGIN = 'https://aavi.vercel.app'
// The live site allows 10 lookups a minute per caller. Seven seconds apart stays under it.
export const WAIT_MS = 7000
const CALL_TIMEOUT_MS = 60_000
const OUT_DIR = join(here, '..', 'test', 'fixtures', 'live')

export function checkOrigin(origin) {
  if (typeof origin !== 'string' || !origin.startsWith('https://')) {
    throw new Error('save-fixtures: the origin must start with https://')
  }
  return new URL(origin).origin
}

export function readEntries(file = join(here, 'fixture-entries.json')) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'))
  if (!Array.isArray(parsed.entries)) throw new Error('save-fixtures: fixture-entries.json holds no entries')
  return parsed.entries
}

async function call(deps, url, init) {
  let response
  try {
    response = await deps.fetch(url, { ...init, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) })
  } catch {
    // The path only. A lookup's address is in the body and never reaches this message.
    throw new Error(`save-fixtures: the site did not answer ${new URL(url).pathname}. Nothing was saved for it.`)
  }
  let body
  try {
    body = await response.json()
  } catch {
    throw new Error(`save-fixtures: ${new URL(url).pathname} did not return JSON. Nothing was saved for it.`)
  }
  return { status: response.status, retryAfter: response.headers.get('retry-after'), body }
}

function stateOf(body) {
  return body !== null && typeof body === 'object' && typeof body.state === 'string' ? body.state : 'none'
}

async function save(deps, name, request, reply) {
  const file = { savedAt: deps.now().toISOString(), request, status: reply.status }
  if (reply.retryAfter !== null && reply.retryAfter !== undefined) file.retryAfter = reply.retryAfter
  file.body = reply.body
  await deps.writeFile(`${name}.json`, `${JSON.stringify(file, null, 2)}\n`)
  deps.print(`${name} ${reply.status} ${stateOf(reply.body)}`)
}

async function lookup(deps, origin, address, confirm) {
  const payload = confirm === undefined ? { address } : { address, confirm }
  const send = () =>
    call(deps, `${origin}/api/lookup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
  let reply = await send()
  if (reply.status === 429) {
    const seconds = Number.parseInt(reply.retryAfter ?? '', 10)
    await deps.sleep((Number.isInteger(seconds) && seconds > 0 ? seconds : 60) * 1000)
    reply = await send()
  }
  return reply
}

export async function saveFixtures({ origin, entries, fetch, writeFile, sleep, print, now }) {
  const base = checkOrigin(origin)
  const deps = { fetch, writeFile, sleep, print, now }
  let lookups = 0
  const spaced = async (address, confirm) => {
    if (lookups > 0) await sleep(WAIT_MS)
    lookups += 1
    return lookup(deps, base, address, confirm)
  }

  for (const entry of entries) {
    const first = await spaced(entry.address)
    await save(deps, entry.name, { method: 'POST', path: '/api/lookup', address: entry.address }, first)

    const state = stateOf(first.body)
    const choice = Array.isArray(first.body?.choices) ? first.body.choices[0] : undefined
    if ((state === 'confirm-address' || state === 'more-than-one-address') && typeof choice === 'string') {
      const second = await spaced(entry.address, choice)
      await save(
        deps,
        `${entry.name}-confirmed`,
        { method: 'POST', path: '/api/lookup', address: entry.address, confirm: choice },
        second,
      )
    }
  }

  for (const name of ['count', 'cities']) {
    const reply = await call(deps, `${base}/api/${name}`, { method: 'GET' })
    await save(deps, name, { method: 'GET', path: `/api/${name}` }, reply)
  }
}

async function main() {
  const origin = process.argv[2] ?? DEFAULT_ORIGIN
  await mkdir(OUT_DIR, { recursive: true })
  await saveFixtures({
    origin,
    entries: readEntries(),
    fetch: globalThis.fetch,
    writeFile: (name, text) => writeToDisk(join(OUT_DIR, name), text, 'utf8'),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    print: (line) => console.log(line),
    now: () => new Date(),
  })
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'save-fixtures: failed')
    process.exitCode = 1
  })
}
