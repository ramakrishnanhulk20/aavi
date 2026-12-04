// Does not compile the MDX or draw the diagrams; the build does that. It only reads the page files and meta.json.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const docsDir = join(webRoot, 'content', 'docs')

// Built from its code point so this file never holds the character it looks for.
const EM_DASH = String.fromCodePoint(0x2014)
const BANNED_WORDS = /\b(safe|no lead|lead-free|clean|seamless|robust|leverage|unlock|empower|delve|cutting-edge|game-changer|revolutionize)\b/i
const SEPARATOR = /^---.*---$/

function listPages(): string[] {
  return readdirSync(docsDir).filter((name) => name.endsWith('.mdx')).sort()
}

function readMeta(): { title?: string; pages: string[] } {
  return JSON.parse(readFileSync(join(docsDir, 'meta.json'), 'utf8')) as { title?: string; pages: string[] }
}

function frontMatter(text: string): Record<string, string> | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (match === null) return null
  const fields: Record<string, string> = {}
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (pair !== null) fields[pair[1] ?? ''] = (pair[2] ?? '').trim().replace(/^["']|["']$/g, '')
  }
  return fields
}

describe('docs content', () => {
  it('has a file for every listed page and lists every file', () => {
    const listed = readMeta().pages.filter((entry) => !SEPARATOR.test(entry))
    for (const entry of listed) expect(existsSync(join(docsDir, `${entry}.mdx`)), `${entry}.mdx`).toBe(true)
    expect(listed.slice().sort()).toEqual(listPages().map((name) => name.replace(/\.mdx$/, '')))
  })

  it.each(listPages())('%s has a title and a description in its front matter', (name) => {
    const fields = frontMatter(readFileSync(join(docsDir, name), 'utf8'))
    expect(fields, 'front matter').not.toBeNull()
    expect((fields?.title ?? '').length, 'title').toBeGreaterThan(0)
    expect((fields?.description ?? '').length, 'description').toBeGreaterThan(0)
  })

  it.each(['meta.json', ...listPages()])('%s holds no em-dash', (name) => {
    expect(readFileSync(join(docsDir, name), 'utf8')).not.toContain(EM_DASH)
  })

  it.each(listPages())('%s holds no HTML comment', (name) => {
    expect(readFileSync(join(docsDir, name), 'utf8')).not.toContain('<!--')
  })

  it.each(listPages())('%s uses none of the banned words outside quoted lines', (name) => {
    const lines = readFileSync(join(docsDir, name), 'utf8').split(/\r?\n/)
    const hits = lines
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => !line.startsWith('>') && BANNED_WORDS.test(line))
      .map(({ line, number }) => `line ${number}: ${line.trim()}`)
    expect(hits).toEqual([])
  })
})
