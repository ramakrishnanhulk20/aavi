// Does not cover: how the platform helper finds the address, the limiter that uses the key,
// or any NODE_ENV value other than the three Next.js sets.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@vercel/functions', () => ({ ipAddress: vi.fn() }))

import { ipAddress } from '@vercel/functions'
import { clientKey } from '../src/clientKey'

const platform = vi.mocked(ipAddress)

function keyFor(address: string | undefined, nodeEnv: string): string | null {
  vi.stubEnv('NODE_ENV', nodeEnv)
  platform.mockReturnValue(address)
  return clientKey(new Request('https://aavi.test/api/lookup'))
}

beforeEach(() => {
  platform.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('clientKey with no address', () => {
  it("gives 'dev-local' under development", () => {
    expect(keyFor(undefined, 'development')).toBe('dev-local')
  })

  it('gives null under production', () => {
    expect(keyFor(undefined, 'production')).toBeNull()
  })

  it('gives null under test', () => {
    expect(keyFor(undefined, 'test')).toBeNull()
  })

  it("gives 'dev-local' under development for an empty address too", () => {
    expect(keyFor('', 'development')).toBe('dev-local')
  })
})

describe('clientKey with an address under development', () => {
  it('returns the key of that address, as before', () => {
    expect(keyFor('203.0.113.7', 'development')).toBe('203.0.113.7')
    expect(keyFor('2001:db8:1:2:aaaa:bbbb:cccc:dddd', 'development')).toBe('2001:db8:1:2::/64')
  })
})
