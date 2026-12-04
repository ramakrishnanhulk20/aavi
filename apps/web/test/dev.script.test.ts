// Does not start the dev server or call a route. It reads package.json,
// docs/deploy.md, .env.example and the source tree only.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(webRoot, '..', '..');

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function localRunSection(): string | null {
  const text = readFileSync(join(repoRoot, 'docs', 'deploy.md'), 'utf8');
  const start = text.indexOf('\n## Environment variables');
  const end = text.indexOf('\n## Ignored Build Step');
  if (start === -1 || end === -1 || end < start) return null;
  const between = text.slice(start + 1, end);
  const heading = /^## (.*(local|locally).*)$/im.exec(between);
  if (heading === null || heading.index === undefined) return null;
  const from = between.slice(heading.index);
  const next = from.indexOf('\n## ', 1);
  return next === -1 ? from : from.slice(0, next);
}

// The names the site itself reads: every name before the owner-only block.
function siteVariableNames(): string[] {
  const lines = readFileSync(join(repoRoot, '.env.example'), 'utf8').split(/\r?\n/);
  const names: string[] = [];
  for (const line of lines) {
    if (/^#\s*Owner/i.test(line)) break;
    const m = /^([A-Z][A-Z0-9_]*)=/.exec(line);
    if (m !== null) names.push(m[1]!);
  }
  return names;
}

describe('local run', () => {
  it('has a dev script equal to next dev', () => {
    const pkg = JSON.parse(readFileSync(join(webRoot, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.dev).toBe('next dev');
  });

  it('keeps the existing scripts beside dev', () => {
    const pkg = JSON.parse(readFileSync(join(webRoot, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.build).toBe('next build');
    expect(pkg.scripts.test).toBe('vitest --run');
  });

  it('has a local-run section in deploy.md between Environment variables and Ignored Build Step', () => {
    expect(localRunSection()).not.toBeNull();
  });

  it('tells the reader to run npm run dev and names every variable the site reads from .env.example', () => {
    const section = localRunSection();
    expect(section).not.toBeNull();
    expect(section).toContain('npm run dev');
    const names = siteVariableNames();
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(section, name).toContain(name);
  });

  it('names no variable in the section that .env.example does not list', () => {
    const section = localRunSection() ?? '';
    const listed = new Set(
      readFileSync(join(repoRoot, '.env.example'), 'utf8')
        .split(/\r?\n/)
        .map((l) => /^([A-Z][A-Z0-9_]*)=/.exec(l)?.[1])
        .filter((n): n is string => n !== undefined),
    );
    const mentioned = section.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g) ?? [];
    const envLike = mentioned.filter((n) => /^(DATABASE|KV|SOCRATA|WRITER|READER|NEXT_PUBLIC|PG)/.test(n));
    for (const n of envLike) expect(listed.has(n), n).toBe(true);
  });

  // The whole list is pinned, not a filtered view of it: a new file under app/ can be a new public route, and a
  // filter would let a differently named file through.
  it('adds no file under app/ beyond the site pages, the route handlers, the docs pages and the Lab, and no middleware file', () => {
    const files = walk(join(webRoot, 'app')).map((f) => relative(join(webRoot, 'app'), f).split(sep).join('/'));
    expect(files.sort()).toEqual([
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
    ]);
    for (const p of ['middleware.ts', 'middleware.js', 'src/middleware.ts', 'src/middleware.js', 'proxy.ts', 'src/proxy.ts']) {
      expect(existsSync(join(webRoot, p)), p).toBe(false);
    }
  });

  it('has no NEXT_PUBLIC_ name in the site source, config, package.json or .env.example', () => {
    const targets = [
      ...walk(join(webRoot, 'app')),
      ...walk(join(webRoot, 'src')),
      join(webRoot, 'next.config.ts'),
      join(webRoot, 'package.json'),
      join(repoRoot, '.env.example'),
    ].filter((f) => existsSync(f));
    expect(targets.length).toBeGreaterThan(0);
    for (const f of targets) expect(readFileSync(f, 'utf8'), f).not.toContain('NEXT_PUBLIC_');
  });
});
