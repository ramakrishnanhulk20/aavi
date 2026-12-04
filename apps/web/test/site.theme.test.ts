// Does not cover: how the switch looks, the browser's own colour scheme, or React hydration. It checks the
// small pure helpers and runs the inline script against stand-ins for the page and the storage.
import { describe, expect, it } from 'vitest'
import { nextTheme, readStoredTheme, SITE_ROOT_ID, THEME_STORAGE_KEY, themeScript } from '../src/site/themeScript'

interface FakeElement {
  attributes: Record<string, string>
  setAttribute(name: string, value: string): void
}

function fakeElement(): FakeElement {
  const attributes: Record<string, string> = {}
  return {
    attributes,
    setAttribute(name, value) {
      attributes[name] = value
    },
  }
}

function runScript(storage: { getItem(key: string): string | null }): FakeElement {
  const root = fakeElement()
  const document = { getElementById: (id: string) => (id === 'aavi-site' ? root : null) }
  const run = new Function('document', 'localStorage', themeScript())
  run(document, storage)
  return root
}

describe('readStoredTheme', () => {
  it('accepts only the two exact words', () => {
    expect(readStoredTheme('light')).toBe('light')
    expect(readStoredTheme('dark')).toBe('dark')
  })

  it.each(['Dark', '', 'blue', ' dark', 'light '])('rejects %j', (value) => {
    expect(readStoredTheme(value)).toBeNull()
  })

  it('rejects null', () => {
    expect(readStoredTheme(null)).toBeNull()
  })
})

describe('nextTheme', () => {
  it('flips in both directions', () => {
    expect(nextTheme('light')).toBe('dark')
    expect(nextTheme('dark')).toBe('light')
  })
})

describe('the names the script and the switch share', () => {
  it('uses the storage key and the root id of the brief', () => {
    expect(THEME_STORAGE_KEY).toBe('aavi-theme')
    expect(SITE_ROOT_ID).toBe('aavi-site')
  })
})

describe('themeScript', () => {
  it('sets dark on the site root when dark is stored', () => {
    const root = runScript({ getItem: (key) => (key === 'aavi-theme' ? 'dark' : null) })
    expect(root.attributes['data-theme']).toBe('dark')
  })

  it('sets light on the site root when light is stored', () => {
    const root = runScript({ getItem: (key) => (key === 'aavi-theme' ? 'light' : null) })
    expect(root.attributes['data-theme']).toBe('light')
  })

  it('sets nothing for a word that is not a theme', () => {
    const root = runScript({ getItem: () => 'blue' })
    expect(root.attributes).toEqual({})
  })

  it('sets nothing when nothing is stored', () => {
    const root = runScript({ getItem: () => null })
    expect(root.attributes).toEqual({})
  })

  it('does not throw when reading storage throws', () => {
    expect(() =>
      runScript({
        getItem: () => {
          throw new Error('storage is blocked')
        },
      }),
    ).not.toThrow()
  })

  it('does not throw when the site root is missing', () => {
    const run = new Function('document', 'localStorage', themeScript())
    expect(() => run({ getElementById: () => null }, { getItem: () => 'dark' })).not.toThrow()
  })

  it('is one self-invoking function and holds no em-dash', () => {
    const script = themeScript()
    expect(script.startsWith('(function')).toBe(true)
    expect(script.endsWith('})()')).toBe(true)
    expect(script).not.toContain(String.fromCharCode(0x2014))
  })
})
