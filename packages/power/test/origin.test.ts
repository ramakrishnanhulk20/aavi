// Covers only a text scan of src/. It does not check what the bundle contains
// or what any request does at run time.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..', 'src')

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  )
}

const files = walk(SRC).map((path) => ({
  name: relative(SRC, path).replaceAll('\\', '/'),
  text: readFileSync(path, 'utf8'),
}))

describe('src scan', () => {
  it('finds source files to scan', () => {
    expect(files.map((f) => f.name)).toContain('origin.ts')
  })

  it('holds https:// in origin.ts only', () => {
    const holders = files.filter((f) => f.text.includes('https://')).map((f) => f.name)
    expect(holders).toEqual(['origin.ts'])
  })

  it('holds the aavi origin once, in origin.ts', () => {
    const origin = files.find((f) => f.name === 'origin.ts')!
    expect(origin.text.match(/https:\/\/aavi\.vercel\.app/g)).toHaveLength(1)
  })

  it('never reads the environment or files, and never turns off TLS checks', () => {
    const banned = [
      'process.env',
      'node:fs',
      'NODE_TLS_REJECT_UNAUTHORIZED',
      'rejectUnauthorized',
      'insecureHTTPParser',
    ]
    for (const f of files) {
      for (const word of banned) {
        expect(f.text.includes(word), `${f.name} mentions ${word}`).toBe(false)
      }
    }
  })
})
