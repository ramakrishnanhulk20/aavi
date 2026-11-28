// Does not cover a registered key, which records for real (recorder.test.ts), or the Detroit refusal.
// Does not cover the command line wrapper `main`. It only calls `recordFixtures`.
import fc from 'fast-check';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordFixtures } from '../scripts/record-fixtures.js';
import { specs } from '../src/specs.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const KEY_PATTERN = /^[a-z][a-z0-9]{0,31}$/;

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'aavi-unknown-key-'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

// A fake transport that records every call. Any call at all fails the property.
function recordingFetch(): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fake = (async (input: Parameters<typeof fetch>[0]) => {
    calls.push(String(input));
    throw new Error('network call made for an unknown key');
  }) as typeof fetch;
  return { fetch: fake, calls };
}

const malformed = fc
  .oneof(
    fc.string({ maxLength: 60 }),
    fc.string({ unit: 'binary', maxLength: 40 }),
    fc.constantFrom('', '..', '../x', 'a/b', 'a\\b', '.', 'Detroit ', 'DENVER', '__proto__', 'a'.repeat(33), '1abc', 'a-b', 'a b'),
  )
  .filter((key) => !KEY_PATTERN.test(key));

const wellFormedUnregistered = fc
  .oneof(
    fc.stringMatching(KEY_PATTERN),
    fc.constantFrom('constructor', 'toString', 'hasownproperty', 'valueof', 'zzzz'),
  )
  .filter((key) => KEY_PATTERN.test(key) && !specs.has(key));

describe('recordFixtures with an unregistered or malformed key', () => {
  // Property 13: An unregistered or malformed key always refuses with no side effect
  // **Validates: Requirements 7.3, 7.4**
  it('refuses with unknown-source, makes no call and writes no file', async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(malformed, wellFormedUnregistered), async (key) => {
        const fake = recordingFetch();
        const outDir = join(root, 'out');
        const result = await recordFixtures(key, fake.fetch, outDir, () => new Date(0));
        expect(result).toEqual({ ok: false, kind: 'unknown-source' });
        expect(fake.calls).toEqual([]);
        expect(existsSync(outDir)).toBe(false);
        expect(readdirSync(root)).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('refuses a few named examples the same way', async () => {
    for (const key of ['', '../x', 'a/b', '__proto__', 'constructor', 'nowhere']) {
      const fake = recordingFetch();
      const outDir = join(root, 'out');
      const result = await recordFixtures(key, fake.fetch, outDir);
      expect(result).toEqual({ ok: false, kind: 'unknown-source' });
      expect(fake.calls).toHaveLength(0);
      expect(existsSync(outDir)).toBe(false);
    }
  });
});
