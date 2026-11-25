// Does not cover the script's main (stdin, process exit), which needs a real process. It covers
// findAcceptedKeys and runHookEvent, with a temporary repository root and a runner that fails the
// test if it is called, so nothing is written under the real repository.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { findAcceptedKeys, runHookEvent } from '../../../../.kiro/hooks/scripts/city-gate.mjs';
import type { GateRunner } from '../../../../.kiro/hooks/scripts/city-gate.mjs';
import { RUNS_HEAVY } from '../helpers/propertyConfig.js';

const sourcesDir = fileURLToPath(new URL('../../sources/', import.meta.url));
const repoRoot = mkdtempSync(join(tmpdir(), 'city-gate-silent-'));
mkdirSync(join(repoRoot, 'packages', 'sources', 'sources'), { recursive: true });
for (const name of readdirSync(sourcesDir).filter((n) => n.endsWith('.json'))) {
  copyFileSync(join(sourcesDir, name), join(repoRoot, 'packages', 'sources', 'sources', name));
}
afterAll(() => rmSync(repoRoot, { recursive: true, force: true }));

const neverRun: GateRunner = async () => {
  throw new Error('a step ran for an event with no accepted key');
};
const fixedNow = () => new Date('2025-01-02T03:04:05.000Z');
const present = new Set(
  readdirSync(sourcesDir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length)),
);

const KEY_RULE = /^[a-z][a-z0-9-]*$/;
const SEPARATORS = ['/', '\\'] as const;

const separator = fc.constantFrom(...SEPARATORS);
const wellFormedKey = fc
  .stringMatching(/^[a-z][a-z0-9-]{0,20}$/)
  .filter((key) => !present.has(key));
const badKey = fc
  .stringMatching(/^[A-Za-z0-9_.-]{1,20}$/)
  .filter((key) => !KEY_RULE.test(key));

function specPath(sep: string, key: string): string {
  return ['packages', 'sources', 'sources', `${key}.json`].join(sep);
}

const noSpecPathEvent = fc
  .jsonValue()
  .filter((value) => !/packages[\\/]+sources[\\/]+sources/i.test(JSON.stringify(value)));

describe('Property 9: an event with no accepted key yields silent success', () => {
  it('returns no key for events that hold no spec path', () => {
    fc.assert(
      fc.property(noSpecPathEvent, (event) => {
        expect(findAcceptedKeys(event, repoRoot)).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns no key for paths in other folders or without the json ending', () => {
    fc.assert(
      fc.property(
        separator,
        fc.constantFrom('akron', 'dc', 'detroit'),
        fc.constantFrom('src', 'test', 'scripts'),
        (sep, key, folder) => {
          const wrongFolder = ['packages', 'sources', folder, `${key}.json`].join(sep);
          const wrongEnding = ['packages', 'sources', 'sources', `${key}.txt`].join(sep);
          expect(findAcceptedKeys({ path: wrongFolder, other: wrongEnding }, repoRoot)).toEqual([]);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns no key when the key fails the key rule', () => {
    fc.assert(
      fc.property(separator, badKey, fc.constantFrom('path', 'file', 'name'), (sep, key, field) => {
        expect(findAcceptedKeys({ [field]: specPath(sep, key) }, repoRoot)).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns no key for a well-formed key with no file in the sources folder', () => {
    fc.assert(
      fc.property(separator, wellFormedKey, (sep, key) => {
        expect(findAcceptedKeys({ files: [specPath(sep, key)] }, repoRoot)).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns no key when every path in a mixed event is rejected', () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(badKey, wellFormedKey), { minLength: 1, maxLength: 5 }),
        separator,
        (keys, sep) => {
          const event = { nested: { list: keys.map((key) => `edited ${specPath(sep, key)} now`) } };
          expect(findAcceptedKeys(event, repoRoot)).toEqual([]);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns no key for a repository root with no sources folder', () => {
    fc.assert(
      fc.property(separator, fc.constantFrom(...present), (sep, key) => {
        const missingRoot = join(repoRoot, 'no-such-folder');
        expect(findAcceptedKeys({ path: specPath(sep, key) }, missingRoot)).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('runHookEvent exits 0 with no output, runs no step, and reports nothing gated', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          noSpecPathEvent.map((event) => JSON.stringify(event)),
          fc.string({ maxLength: 40 }).filter((text) => {
            try {
              JSON.parse(text);
              return false;
            } catch {
              return true;
            }
          }),
          fc.tuple(separator, wellFormedKey).map(([sep, key]) =>
            JSON.stringify({ path: specPath(sep, key) }),
          ),
        ),
        async (eventText) => {
          const result = await runHookEvent(eventText, repoRoot, neverRun, {}, fixedNow);
          expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
          const report = readFileSync(join(repoRoot, '.city-gate', 'report.txt'), 'utf8').split('\n');
          expect(report[0]).toBe('city gate: nothing gated');
          expect(report[2]).toBe('keys: none');
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
