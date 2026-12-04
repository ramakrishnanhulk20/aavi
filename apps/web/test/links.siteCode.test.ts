// Links typed into the site's own code and docs, outside a spec, are checked here in one place. Does not cover a
// valid https link to the wrong page, which is caught in review.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
// The run-it page tells a developer where their own dev server answers.
const ALLOWED = ['content/docs/run-it.mdx: http://localhost:3000']

function filesUnder(folder: string): string[] {
  const root = join(webRoot, folder)
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((entry) => join(root, entry))
    .filter((path) => statSync(path).isFile() && /\.(ts|tsx|mdx|md)$/.test(path))
}

describe('links written into the site code and docs', () => {
  it('all use https', () => {
    const files = [...filesUnder('src'), ...filesUnder('app'), ...filesUnder('content')]
    expect(files.length).toBeGreaterThan(50)
    const found = files.flatMap((path) => {
      const name = relative(webRoot, path).split(sep).join('/')
      const urls = readFileSync(path, 'utf8').match(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"`)>\]]*/gi) ?? []
      return urls.filter((url) => !url.startsWith('https://')).map((url) => `${name}: ${url}`)
    })
    expect(found).toEqual(ALLOWED)
  })
})
