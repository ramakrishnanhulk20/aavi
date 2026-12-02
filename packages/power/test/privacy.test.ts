// Does not cover: the stdio transport, which carries protocol messages on
// stdout by design, and the bundled dist/server.mjs. It checks the Server code
// in memory only: nothing it runs writes to stdout, stderr or a console method,
// and no typed address or confirm text comes back in a non-answer or a refusal.
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../src/server.js'
import { createFakeFetch, jsonResponse, never, reject, respond, type Step } from './support/fakeFetch.js'

// Fake values that are never a real home. The public building stays in the fixtures.
const ADDRESS_A = 'ZZ-TYPED-ADDRESS-A-7731'
const CONFIRM_A = 'ZZ-TYPED-CONFIRM-A-4419'
const ADDRESS_B = 'ZZ-TYPED-ADDRESS-B-2208'

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')

const body = (text: string): Step => respond(() => jsonResponse(text))
const status = (code: number, headers: Record<string, string> = {}): Step =>
  respond(() => new Response('internal detail ZZ-SERVER-TEXT', { status: code, headers }))

async function connect(steps: Step[]) {
  const fake = createFakeFetch(steps)
  const server = createServer({ fetch: fake.fetch, lookupTimeoutMs: 30, citiesTimeoutMs: 30 })
  const client = new Client({ name: 'privacy', version: '0.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  return { client, fake }
}

type Spies = { writes: string[]; restore: () => void }

function spyOnOutput(): Spies {
  const writes: string[] = []
  const record = (...args: unknown[]) => {
    writes.push(args.map(String).join(' '))
    return true
  }
  const spies = [
    vi.spyOn(process.stdout, 'write').mockImplementation(record as never),
    vi.spyOn(process.stderr, 'write').mockImplementation(record as never),
    ...(['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(((...args: unknown[]) => {
        record(...args)
      }) as never),
    ),
  ]
  return { writes, restore: () => spies.forEach((s) => s.mockRestore()) }
}

// Everything the caller can see for one call: a thrown message, or the text
// blocks and the structured content.
async function callText(client: Client, name: string, args: Record<string, unknown>): Promise<string> {
  try {
    const res = await client.callTool({ name, arguments: args })
    return JSON.stringify({ content: res.content, structured: res.structuredContent })
  } catch (e) {
    return `thrown: ${String((e as Error).message)}`
  }
}

type Call = { tool: string; args: Record<string, unknown>; step?: Step }

const longText = (token: string, length: number): string => token + 'x'.repeat(length - token.length)

describe('privacy of both tools', () => {
  const lookupCalls: Call[] = [
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body(fixture('lookup.answer.json')) },
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body(fixture('lookup.more-than-one-address.json')) },
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body(fixture('lookup.no-exact-match.json')) },
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body('{"state":"address-not-found"}') },
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body('{"state":"could-not-confirm-unique-match"}') },
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body('{"state":"source-unavailable"}') },
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body('{"state":"source-changed"}') },
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body('{"state":"not-covered"}') },
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body('{"state":"could-not-confirm-utility","utilities":[{"name":"Public Works"}]}') },
    { tool: 'lookup_address', args: { address: ADDRESS_A }, step: body('{"state":"confirm-address","choices":["2 WOODWARD AVE, DETROIT, MI, 48226"]}') },
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: CONFIRM_A }, step: body(fixture('lookup.answer.json')) },
    // Failures
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: CONFIRM_A }, step: status(500) },
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: CONFIRM_A }, step: status(429, { 'retry-after': '30' }) },
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: CONFIRM_A }, step: status(302, { location: 'https://example.com/x' }) },
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: CONFIRM_A }, step: reject(new Error(`boom ${ADDRESS_A} ${CONFIRM_A}`)) },
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: CONFIRM_A }, step: never() },
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: CONFIRM_A }, step: body('not json ZZ-SERVER-TEXT') },
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: CONFIRM_A }, step: body('{"state":"mystery"}') },
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: CONFIRM_A }, step: body(' '.repeat(70000) + '{}') },
  ]

  const statsCalls: Call[] = [
    { tool: 'city_stats', args: { city: 'all' }, step: body(fixture('cities.all.json')) },
    { tool: 'city_stats', args: { city: 'detroit' }, step: body(fixture('cities.detroit.json')) },
    { tool: 'city_stats', args: { city: 'detroit' }, step: status(500) },
    { tool: 'city_stats', args: { city: 'detroit' }, step: status(429, { 'retry-after': '12' }) },
    { tool: 'city_stats', args: { city: 'all' }, step: reject(new Error('boom ZZ-SERVER-TEXT')) },
    { tool: 'city_stats', args: { city: 'all' }, step: never() },
    { tool: 'city_stats', args: { city: 'all' }, step: body('{"cities":"nope"}') },
  ]

  // Input the SDK refuses, with the typed text inside a value. No request is made.
  const refusals: Call[] = [
    { tool: 'lookup_address', args: { address: longText(ADDRESS_A, 101) } },
    { tool: 'lookup_address', args: { address: ADDRESS_A, confirm: longText(CONFIRM_A, 201) } },
    { tool: 'lookup_address', args: { address: ADDRESS_A, extra: CONFIRM_A } },
    { tool: 'lookup_address', args: { address: 12345, confirm: CONFIRM_A } },
    { tool: 'lookup_address', args: { address: '', confirm: CONFIRM_A } },
    { tool: 'city_stats', args: { city: ADDRESS_A } },
    { tool: 'city_stats', args: { city: 'all', extra: ADDRESS_A } },
  ]

  it('writes nothing to stdout, stderr or a console method on any path', async () => {
    const all = [...lookupCalls, ...statsCalls, ...refusals]
    const { client } = await connect(all.flatMap((c) => (c.step ? [c.step] : [])))
    const spies = spyOnOutput()
    try {
      for (const c of all) await callText(client, c.tool, c.args)
    } finally {
      spies.restore()
    }
    expect(spies.writes).toEqual([])
  })

  it('puts no typed address or confirm text in a failure or a non-answer', async () => {
    const nonAnswers = lookupCalls.slice(3)
    const { client } = await connect(nonAnswers.flatMap((c) => (c.step ? [c.step] : [])))
    for (const c of nonAnswers) {
      const text = await callText(client, c.tool, c.args)
      expect(text).not.toContain(ADDRESS_A)
      expect(text).not.toContain(CONFIRM_A)
      expect(text).not.toContain('ZZ-SERVER-TEXT')
    }
  })

  it('puts no typed text in a success result either, since the reply holds none', async () => {
    const { client } = await connect([body(fixture('lookup.answer.json')), body(fixture('cities.all.json'))])
    const a = await callText(client, 'lookup_address', { address: ADDRESS_A, confirm: CONFIRM_A })
    const s = await callText(client, 'city_stats', { city: 'all' })
    for (const text of [a, s]) {
      expect(text).not.toContain(ADDRESS_A)
      expect(text).not.toContain(CONFIRM_A)
    }
  })

  it('puts no typed text in the stats failures', async () => {
    const calls = statsCalls.slice(2)
    const { client } = await connect(calls.flatMap((c) => (c.step ? [c.step] : [])))
    for (const c of calls) {
      const text = await callText(client, c.tool, c.args)
      expect(text).not.toContain('ZZ-SERVER-TEXT')
    }
  })

  it('puts no typed text in a refusal and makes no request for it', async () => {
    const { client, fake } = await connect([])
    for (const c of refusals) {
      const text = await callText(client, c.tool, c.args)
      expect(text).not.toContain(ADDRESS_A)
      expect(text).not.toContain(CONFIRM_A)
      expect(text).not.toContain('xxxxxxxxxx')
    }
    expect(fake.calls).toEqual([])
  })

  it('holds nothing from a first call in a second call, success or failure', async () => {
    const first = fixture('lookup.answer.json')
    const matched = (JSON.parse(first) as { matchedAddress: string }).matchedAddress
    const { client, fake } = await connect([body(first), status(500), body('{"state":"source-unavailable"}')])

    const one = await callText(client, 'lookup_address', { address: ADDRESS_A, confirm: CONFIRM_A })
    expect(one).toContain(matched)

    const two = await callText(client, 'lookup_address', { address: ADDRESS_B })
    const three = await callText(client, 'lookup_address', { address: ADDRESS_B })
    for (const text of [two, three]) {
      expect(text).not.toContain(ADDRESS_A)
      expect(text).not.toContain(CONFIRM_A)
      expect(text).not.toContain(matched)
    }

    expect(fake.calls).toHaveLength(3)
    for (const call of fake.calls.slice(1)) {
      expect(call.body).toBe(JSON.stringify({ address: ADDRESS_B }))
    }
  })
})
