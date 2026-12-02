// Regenerates src/cityKeys.ts, then bundles the server into one file. Usage: node build.mjs [--out <file>]
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { buildOptions } from './buildOptions.mjs'

const here = dirname(fileURLToPath(import.meta.url))

let out
const args = process.argv.slice(2)
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out' && args[i + 1]) {
    out = resolve(args[++i])
  } else {
    console.error('usage: build.mjs [--out <file>]')
    process.exit(2)
  }
}

execFileSync(process.execPath, [resolve(here, 'gen-city-keys.mjs')], { stdio: 'inherit' })

const options = buildOptions(out)
await build(options)

// Git leaves the bytes alone (.gitattributes -text), so the file must already use LF.
const text = readFileSync(options.outfile, 'utf8')
if (text.includes('\r')) writeFileSync(options.outfile, text.replace(/\r\n?/g, '\n'))
