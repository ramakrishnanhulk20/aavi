// Does not cover: files nested below the repository root, or the full gitignore syntax (only exact
// names and "*.ext" patterns are understood here).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');

// Files that belong in git at the root. Anything else at the root must be ignored.
const tracked = new Set(['.env.example', '.gitattributes', '.gitignore', 'LICENSE', 'README.md', 'package.json', 'package-lock.json']);

function ignoreLines(): string[] {
  return readFileSync(join(root, '.gitignore'), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#') && !line.startsWith('!'));
}

function isIgnored(name: string, lines: string[]): boolean {
  return lines.some((line) => {
    if (line === name) return true;
    if (line.startsWith('*.') && !line.includes('/')) return name.endsWith(line.slice(1));
    return false;
  });
}

describe('hygiene: repository root', () => {
  it('hygiene: .gitignore lists .vt.json', () => {
    expect(ignoreLines()).toContain('.vt.json');
  });

  it('hygiene: every file at the root is tracked or ignored', () => {
    const lines = ignoreLines();
    const loose = readdirSync(root)
      .filter((name) => statSync(join(root, name)).isFile())
      .filter((name) => !tracked.has(name) && !isIgnored(name, lines));
    expect(loose).toEqual([]);
  });
});

describe('hygiene: parts.ts comment', () => {
  it('hygiene: the field order comment sits directly above declaredParts', () => {
    const lines = readFileSync(join(here, '..', 'src', 'parts.ts'), 'utf8').split(/\r?\n/);
    const start = lines.findIndex((line) => line.startsWith('// The one place the field order is written down'));
    expect(start).toBeGreaterThanOrEqual(0);
    let end = start;
    while (end < lines.length && lines[end]!.startsWith('//')) end += 1;
    expect(lines[end]).toMatch(/^export function declaredParts\b/);
  });
});
