// Does not run setup.mjs or migrate.mjs, and does not open a database
// connection. It reads docs/deploy.md only.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const guide = readFileSync(join(repoRoot, 'docs', 'deploy.md'), 'utf8');

describe('hygiene: deploy guide states the owner URL form', () => {
  it('names ?sslmode=verify-full', () => {
    expect(guide).toContain('sslmode=verify-full');
    expect(guide).toContain('?sslmode=verify-full');
  });

  it('says the URL ends with no query or with exactly that query', () => {
    expect(guide).toMatch(/no query/i);
    expect(guide).toMatch(/exactly\s+`?\?sslmode=verify-full`?/i);
  });

  it('says why: the scripts refuse any other query', () => {
    expect(guide).toMatch(/setup\.mjs/);
    expect(guide).toMatch(/migrate\.mjs/);
    expect(guide).toMatch(/refuse/i);
  });

  it('says how to change the Neon default string', () => {
    expect(guide).toMatch(/Neon/);
    expect(guide).toContain('channel_binding');
    expect(guide).toMatch(/remove/i);
  });

  it('shows connection strings with placeholders only', () => {
    const urls = guide.match(/postgres(?:ql)?:\/\/[^\s`'"]+/g) ?? [];
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).toMatch(/^postgres(?:ql)?:\/\/<user>:<password>@<host>\/<database>/);
    }
    expect(guide).not.toMatch(/\.neon\.tech/i);
  });
});
