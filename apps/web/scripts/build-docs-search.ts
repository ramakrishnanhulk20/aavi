import { mkdirSync, writeFileSync } from 'node:fs'
import { register } from 'fumadocs-mdx/node'

// The macro in the page source only compiles under Next or this loader, so the loader is switched on first.
register()

const { source } = await import('../src/docs/source.ts')
const { createFromSource } = await import('fumadocs-core/search/server')

const index = await createFromSource(source).export()

mkdirSync('public', { recursive: true })
writeFileSync('public/docs-search.json', JSON.stringify(index))
console.log(`docs search index: ${source.getPages().length} pages`)
