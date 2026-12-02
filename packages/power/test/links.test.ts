// Covers httpsLink only. It does not cover where the callers use the result,
// and it does not test generated inputs (the property tests do that).
import { describe, expect, it } from 'vitest'
import { httpsLink } from '../src/links.js'

describe('httpsLink', () => {
  it('drops javascript: links', () => {
    expect(httpsLink('javascript:alert(1)')).toBeNull()
  })

  it('drops javascript: links in mixed case', () => {
    expect(httpsLink('JaVaScRiPt:alert(1)')).toBeNull()
  })

  it('drops data: links', () => {
    expect(httpsLink('data:text/html,<b>x</b>')).toBeNull()
    expect(httpsLink('data:')).toBeNull()
  })

  it('drops http: links', () => {
    expect(httpsLink('http://example.com/')).toBeNull()
    expect(httpsLink('http://')).toBeNull()
  })

  it('drops strings that do not parse', () => {
    expect(httpsLink('not a url')).toBeNull()
    expect(httpsLink('')).toBeNull()
    expect(httpsLink('https://')).toBeNull()
  })

  it('drops values that are not strings', () => {
    expect(httpsLink(undefined)).toBeNull()
    expect(httpsLink(null)).toBeNull()
    expect(httpsLink(42)).toBeNull()
    expect(httpsLink({ href: 'https://example.com/' })).toBeNull()
    expect(httpsLink(['https://example.com/'])).toBeNull()
  })

  it('returns the parsed form when the link has leading spaces', () => {
    expect(httpsLink('   https://example.com/a')).toBe('https://example.com/a')
  })

  it('returns the parsed form when the link has an embedded tab', () => {
    expect(httpsLink('https://exam\tple.com/a')).toBe('https://example.com/a')
  })

  it('drops a link whose scheme is hidden behind a tab and is not https', () => {
    expect(httpsLink('java\tscript:alert(1)')).toBeNull()
  })

  it('drops a link longer than 300 characters', () => {
    const long = 'https://example.com/' + 'a'.repeat(281)
    expect(long.length).toBe(301)
    expect(httpsLink(long)).toBeNull()
  })

  it('keeps a link of exactly 300 characters', () => {
    const edge = 'https://example.com/' + 'a'.repeat(280)
    expect(edge.length).toBe(300)
    expect(httpsLink(edge)).toBe(edge)
  })

  it('returns a good link as the parsed href', () => {
    expect(httpsLink('HTTPS://Example.COM')).toBe('https://example.com/')
    expect(httpsLink('https://example.com/path?q=1')).toBe('https://example.com/path?q=1')
  })
})
