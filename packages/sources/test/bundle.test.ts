// Builds src/index.ts into one file with esbuild, loads it and checks it works.
// It does not cover the Crew App's own esbuild settings or any bundler other than esbuild.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

interface Bundled {
  detroitSpec: { key: string };
  census: (spec: unknown, deps: { fetch: typeof fetch }) => Promise<{ version: string }>;
}

it(
  'a single-file esbuild bundle exports detroitSpec and stamps the package.json version',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aavi-bundle-'));
    try {
      const outfile = join(dir, 'bundle.mjs');
      await build({
        entryPoints: [join(PACKAGE_FOLDER, 'src', 'index.ts')],
        bundle: true,
        format: 'esm',
        platform: 'node',
        target: 'node22',
        outfile,
        logLevel: 'silent',
      });

      const text = readFileSync(outfile, 'utf8');
      expect(text).not.toContain('node:fs');
      expect(text).not.toContain('node:path');

      const bundled = (await import(pathToFileURL(outfile).href)) as Bundled;
      expect(bundled.detroitSpec.key).toBe('detroit');

      const reply = JSON.parse(
        readFileSync(join(PACKAGE_FOLDER, 'test', 'fixtures', 'feed-census.json'), 'utf8'),
      ) as unknown;
      const fake = createFakeFetch(() => ({ json: reply }));
      const result = await bundled.census(bundled.detroitSpec, { fetch: fake.fetch });
      const onDisk = JSON.parse(readFileSync(join(PACKAGE_FOLDER, 'package.json'), 'utf8')) as {
        version: string;
      };
      expect(onDisk.version).toBe('0.10.0');
      expect(result.version).toBe(onDisk.version);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(existsSync(dir)).toBe(false);
  },
  30_000,
);
