// Does not cover what the handlers do, their limits, or the built output.
// It only reads the source tree under apps/web/app.
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const appDir = join(webRoot, 'app');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const files = walk(appDir)
  .map((f) => relative(appDir, f).split(sep).join('/'))
  .sort();

const ROUTES = [
  'api/check/route.ts',
  'api/cities/route.ts',
  'api/count/route.ts',
  'api/lookup/route.ts',
];

// Every file under app/, not only the ones named page or route. Next.js turns a new file here into a new public
// route, and a filtered list would let a differently named file through. A new page adds its line here on purpose.
const APP_FILES = [
  'accuracy/page.tsx',
  'api/check/route.ts',
  'api/cities/route.ts',
  'api/count/route.ts',
  'api/lookup/route.ts',
  'cities/page.tsx',
  'docs/[[...slug]]/page.tsx',
  'docs/layout.tsx',
  'globals.css',
  'icon.svg',
  'lab/SiteDriver.tsx',
  'lab/page.tsx',
  'layout.tsx',
  'meter/page.tsx',
  'page.tsx',
  'utilities/page.tsx',
];

describe('route list', () => {
  it('holds exactly the four route handler files', () => {
    expect(files.filter((f) => /(^|\/)route\.[jt]sx?$/.test(f))).toEqual(ROUTES);
  });

  it('holds exactly the files in APP_FILES under app/, and no other', () => {
    expect(files).toEqual(APP_FILES);
  });

  it('has no middleware file in any place Next.js reads one', () => {
    for (const p of ['middleware.ts', 'middleware.js', 'src/middleware.ts', 'src/middleware.js', 'proxy.ts', 'src/proxy.ts']) {
      expect(existsSync(join(webRoot, p)), p).toBe(false);
    }
  });

  it.each(ROUTES)('%s exports dynamic = force-dynamic', (route) => {
    const text = readFileSync(join(appDir, route), 'utf8');
    expect(text).toMatch(/^export const dynamic\s*=\s*'force-dynamic'/m);
  });
});
