// Covers only a text scan of src/ and scripts/ for quoted city keys. It does not parse the code, so a key built by joining strings is not caught. Test files are not scanned.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

const KNOWN_NINE = ['detroit', 'denver', 'philadelphia', 'dallas', 'stlouis', 'dc', 'akron', 'nys', 'pittsburgh'];
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GENERATED = 'registry.generated.ts';

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path);
    return entry.name.endsWith('.ts') && entry.name !== GENERATED ? [path] : [];
  });
}

const files = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'scripts'))].map((path) => ({
  name: relative(ROOT, path).split(sep).join('/'),
  lines: readFileSync(path, 'utf8').split(/\r?\n/),
}));

const QUOTED = new RegExp(`(['"\`])(${KNOWN_NINE.join('|')})\\1`, 'g');

// The two named exceptions: detroitSpec's lookup, and the recorder's refusal of Detroit.
function allowed(file: string, key: string, line: string): boolean {
  if (key !== 'detroit') return false;
  if (file === 'src/specs.ts') return line.includes('detroitSpec');
  if (file === 'scripts/record-fixtures.ts') return /key\s*(===|!==)\s*'detroit'/.test(line);
  return false;
}

function offenders(file: { name: string; lines: string[] }): string[] {
  return file.lines.flatMap((line, index) =>
    [...line.matchAll(QUOTED)]
      .filter((m) => !allowed(file.name, m[2] as string, line))
      .map((m) => `${file.name}:${index + 1} ${m[2]}`),
  );
}

describe('no source file names a city', () => {
  it('scans at least one file under each folder', () => {
    expect(files.some((f) => f.name.startsWith('src/'))).toBe(true);
    expect(files.some((f) => f.name.startsWith('scripts/'))).toBe(true);
    expect(files.some((f) => f.name.endsWith(GENERATED))).toBe(false);
  });

  // Property 9: No source file under src/ or scripts/ names a Known_Nine city, except the two named exceptions
  // **Validates: Requirements 4.1, 4.3, 4.4**
  it('finds no quoted Known_Nine key in any scanned file', () => {
    fc.assert(
      fc.property(fc.constantFrom(...files.map((f) => f.name)), (name) => {
        expect(offenders(files.find((f) => f.name === name) as (typeof files)[number])).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('flags a quoted key in an ordinary file', () => {
    fc.assert(
      fc.property(fc.constantFrom(...KNOWN_NINE), fc.constantFrom("'", '"', '`'), (key, q) => {
        const file = { name: 'src/other.ts', lines: [`const x = ${q}${key}${q};`] };
        expect(offenders(file)).toHaveLength(1);
      }),
    );
  });

  it('ignores a key that is only part of a longer word', () => {
    fc.assert(
      fc.property(fc.constantFrom(...KNOWN_NINE), fc.stringMatching(/^[a-z]{1,6}$/), (key, tail) => {
        const file = { name: 'src/other.ts', lines: [`const x = '${key}${tail}';`] };
        expect(offenders(file)).toEqual([]);
      }),
    );
  });
});
