// Does not cover: reply mapping, failures, size caps, or the bundled stdio
// process. It checks the exact request of each tool and that startup sends none.
import { describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../src/server.js'
import { CITY_KEYS } from '../src/cityKeys.js'
import { createFakeFetch, jsonResponse, respond } from './support/fakeFetch.js'

async function connect(steps = [respond(() => jsonResponse('{"state":"address-not-found"}'))]) {
  const fake = createFakeFetch(steps)
  const server = createServer({ fetch: fake.fetch })
  const client = new Client({ name: 'test', version: '0.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  return { fake, client }
}

describe('exact requests', () => {
  it('lookup_address sends one POST with the address only', async () => {
    const { fake, client } = await connect()
    await client.callTool({ name: 'lookup_address', arguments: { address: '10062 Yosemite St, Detroit, MI 48204' } })
    expect(fake.calls).toEqual([
      {
        url: 'https://aavi.vercel.app/api/lookup',
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '{"address":"10062 Yosemite St, Detroit, MI 48204"}',
        redirect: 'manual',
      },
    ])
  })

  it('lookup_address sends confirm in the body when given, never in the URL', async () => {
    const { fake, client } = await connect()
    await client.callTool({
      name: 'lookup_address',
      arguments: { address: '1 Main St', confirm: '1 MAIN ST, DETROIT, MI, 48201' },
    })
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]!.url).toBe('https://aavi.vercel.app/api/lookup')
    expect(JSON.parse(fake.calls[0]!.body!)).toEqual({ address: '1 Main St', confirm: '1 MAIN ST, DETROIT, MI, 48201' })
  })

  it('lookup_address accepts the limits: 100 character address, 200 character confirm', async () => {
    const { fake, client } = await connect()
    await client.callTool({ name: 'lookup_address', arguments: { address: 'a'.repeat(100), confirm: 'c'.repeat(200) } })
    expect(fake.calls).toHaveLength(1)
  })

  it('city_stats sends one GET with source=<key> for each key', async () => {
    for (const key of CITY_KEYS) {
      const { fake, client } = await connect([respond(() => jsonResponse('{"cities":[]}'))])
      await client.callTool({ name: 'city_stats', arguments: { city: key } })
      expect(fake.calls).toEqual([
        {
          url: `https://aavi.vercel.app/api/cities?source=${key}`,
          method: 'GET',
          headers: { accept: 'application/json' },
          body: undefined,
          redirect: 'manual',
        },
      ])
    }
  })

  it('city_stats with all sends one GET with no query', async () => {
    const { fake, client } = await connect([respond(() => jsonResponse('{"cities":[]}'))])
    await client.callTool({ name: 'city_stats', arguments: { city: 'all' } })
    expect(fake.calls).toEqual([
      {
        url: 'https://aavi.vercel.app/api/cities',
        method: 'GET',
        headers: { accept: 'application/json' },
        body: undefined,
        redirect: 'manual',
      },
    ])
  })
})

describe('refusals and startup', () => {
  it('sends no request after initialize and tools/list', async () => {
    const { fake, client } = await connect([])
    const list = await client.listTools()
    expect(list.tools.map((t) => t.name).sort()).toEqual(['city_stats', 'lookup_address'])
    expect(fake.calls).toHaveLength(0)
  })

  it.each([
    ['empty address', { address: '' }],
    ['101 character address', { address: 'a'.repeat(101) }],
    ['empty confirm', { address: 'a', confirm: '' }],
    ['201 character confirm', { address: 'a', confirm: 'c'.repeat(201) }],
    ['numeric address', { address: 5 }],
    ['extra key', { address: 'a', extra: 1 }],
    ['missing address', {}],
  ])('lookup_address refuses %s with no request', async (_name, args) => {
    const { fake, client } = await connect([])
    await client.callTool({ name: 'lookup_address', arguments: args }).catch(() => undefined)
    expect(fake.calls).toHaveLength(0)
  })

  it.each([['../x'], ['detroit&x=1'], ['DETROIT'], ['__proto__'], ['']])(
    'city_stats refuses city %j with no request',
    async (city) => {
      const { fake, client } = await connect([])
      await client.callTool({ name: 'city_stats', arguments: { city } }).catch(() => undefined)
      expect(fake.calls).toHaveLength(0)
    },
  )

  // JSON.parse makes "__proto__" an own key. zod ignores such a key, so the
  // server checks the raw keys itself and refuses it like any other extra key.
  it.each([
    ['lookup_address', '{"address":"10062 Yosemite St, Detroit, MI","__proto__":{"x":1}}'],
    ['city_stats', '{"city":"detroit","__proto__":{"x":1}}'],
  ])('%s refuses an own __proto__ key with no request', async (name, json) => {
    const { fake, client } = await connect()
    const args = JSON.parse(json) as Record<string, unknown>
    expect(Object.keys(args)).toContain('__proto__')
    const res = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean
      content: { text: string }[]
    }
    expect(res.isError).toBe(true)
    expect(res.content[0]!.text).toBe(
      `MCP error -32602: Input validation error: Invalid arguments for tool ${name}: Unrecognized key: "__proto__"`,
    )
    expect(fake.calls).toHaveLength(0)
  })
  it('city_stats refuses an extra key with no request', async () => {
    const { fake, client } = await connect([])
    await client.callTool({ name: 'city_stats', arguments: { city: 'detroit', source: 'x' } }).catch(() => undefined)
    expect(fake.calls).toHaveLength(0)
  })
})
