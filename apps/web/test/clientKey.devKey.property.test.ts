// Feature: site-hero, Property 12: clientKey development fallback
// Does not cover: the /64 grouping itself (clientKey.test.ts), or an address the parser refuses.
import fc from 'fast-check'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@vercel/functions', () => ({ ipAddress: vi.fn() }))

import { ipAddress } from '@vercel/functions'
import { clientKey } from '../src/clientKey'

const platform = vi.mocked(ipAddress)

afterEach(() => {
  vi.unstubAllEnvs()
})

// Half of the draws are exactly 'development', so the branch under test is reached in most runs.
const nodeEnv = fc.oneof(
  { weight: 3, arbitrary: fc.constant('development') },
  { weight: 2, arbitrary: fc.constantFrom('production', 'test', 'Development', 'dev', 'development ', '') },
  { weight: 1, arbitrary: fc.string({ maxLength: 12 }) },
)

// The reference: three branches over whether an address exists and what NODE_ENV says.
function expected(address: string | undefined, env: string): string | null {
  if (address !== undefined) return address
  return env === 'development' ? 'dev-local' : null
}

describe('Property 12: clientKey development fallback', () => {
  // **Validates: Requirements 2.1, 2.2, 2.3**
  it("returns 'dev-local' only with no address under exactly 'development'", () => {
    let fallbackCases = 0
    fc.assert(
      fc.property(nodeEnv, fc.option(fc.ipV4(), { nil: undefined, freq: 2 }), (env, address) => {
        vi.stubEnv('NODE_ENV', env)
        platform.mockReturnValue(address)
        if (address === undefined && env === 'development') fallbackCases += 1
        const got = clientKey(new Request('https://aavi.test/api/lookup'))
        expect(got).toBe(expected(address, env))
      }),
      { numRuns: 200 },
    )
    expect(fallbackCases).toBeGreaterThan(0)
  })
})
