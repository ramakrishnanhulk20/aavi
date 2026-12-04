// Does not cover whether the platform sends the header; the live check after each deploy does (curl -sI on the site).
import { describe, expect, it } from 'vitest'
import { CONTENT_SECURITY_POLICY } from '../src/securityHeaders'

const rules = new Map(
  CONTENT_SECURITY_POLICY.split(';').map((rule) => {
    const [name, ...values] = rule.trim().split(/\s+/)
    return [name, values] as const
  }),
)

describe('the content security policy', () => {
  it('lets the page connect only to this site and stops other sites framing it', () => {
    expect(rules.get('connect-src')).toEqual(["'self'"])
    expect(rules.get('frame-ancestors')).toEqual(["'none'"])
    expect(rules.get('object-src')).toEqual(["'none'"])
  })

  it('holds no script rule, so pages stay cacheable without a per-request nonce', () => {
    expect([...rules.keys()].filter((name) => name.startsWith('script-src') || name === 'default-src')).toEqual([])
  })
})
