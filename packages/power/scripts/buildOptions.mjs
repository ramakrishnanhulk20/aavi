// The one set of esbuild options. build.mjs and the build test both use it, so a test build matches the shipped file.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// The SDK's dependencies include CommonJS code that calls require. An ES module has none, so the banner defines it.
const banner = "import { createRequire as __aaviCreateRequire } from 'node:module';\nconst require = __aaviCreateRequire(import.meta.url);"

export function buildOptions(outfile = resolve(packageRoot, 'dist/server.mjs')) {
  return {
    absWorkingDir: packageRoot,
    entryPoints: ['src/main.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile: resolve(outfile),
    minify: false,
    minifyWhitespace: true,
    minifyIdentifiers: false,
    minifySyntax: false,
    sourcemap: false,
    legalComments: 'none',
    banner: { js: banner },
    logLevel: 'warning',
  }
}

export { packageRoot }
