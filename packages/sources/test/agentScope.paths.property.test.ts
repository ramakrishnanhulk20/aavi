// Property 18 for checkScope. Not covered here: the bad-key, spec-deleted and
// not-regular-file verdicts, git output parsing, and the command entry point.
// Feature: city-as-data, Property 18: The scope check accepts only a single key's files and rejects everything else
// **Validates: Requirements 13.2, 13.3, 13.4, 13.10**

import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkScope, type ChangedFile, type ChangedFileStatus } from '../scripts/agent-scope.js';

const keyArb = fc.stringMatching(/^[a-z][a-z0-9]{0,31}$/);
const statusArb = fc.constantFrom<ChangedFileStatus>('added', 'modified', 'type-changed');
const segmentArb = fc.stringMatching(/^[A-Za-z0-9_.-]{1,12}$/).filter((s) => s !== '.' && s !== '..');

const specPath = (key: string): string => `packages/sources/sources/${key}.json`;

function fixturePathArb(key: string): fc.Arbitrary<string> {
  return fc
    .array(segmentArb, { minLength: 1, maxLength: 3 })
    .map((parts) => `packages/sources/test/fixtures/${key}/${parts.join('/')}`);
}

// One path under the Allowed_Paths of the key: its spec, or a file in its fixture folder.
function ownPathArb(key: string): fc.Arbitrary<string> {
  return fc.oneof(fc.constant(specPath(key)), fixturePathArb(key));
}

const SPEC_OR_FIXTURE =
  /^packages\/sources\/(sources\/[^/]+\.json|test\/fixtures\/[^/]+\/.+)$/;

// Paths that sit under no key: near misses of the allowed shapes, and ordinary files.
const outsidePathArb: fc.Arbitrary<string> = fc
  .oneof(
    fc.array(segmentArb, { minLength: 1, maxLength: 4 }).map((p) => p.join('/')),
    segmentArb.map((s) => `packages/sources/src/${s}.ts`),
    segmentArb.map((s) => `packages/sources/sources/${s}.json.bak`),
    segmentArb.map((s) => `packages/sources/sources/nested/${s}.json`),
    segmentArb.map((s) => `packages/sources/test/fixtures/${s}`),
    segmentArb.map((s) => `packages/sources/test/${s}.test.ts`),
    segmentArb.map((s) => `.github/workflows/${s}.yml`),
    segmentArb.map((s) => `apps/web/${s}`),
  )
  .filter((p) => !SPEC_OR_FIXTURE.test(p));

const withStatus = (paths: readonly string[], statuses: readonly ChangedFileStatus[]): ChangedFile[] =>
  paths.map((path, i) => ({ path, status: statuses[i % statuses.length]! }));

const allRegular = (): boolean => true;

describe('Property 18: scope check on changed paths', () => {
  it('accepts any non-empty set of one key\'s own files and names that key', () => {
    fc.assert(
      fc.property(
        keyArb.chain((key) =>
          fc.record({
            key: fc.constant(key),
            paths: fc.uniqueArray(ownPathArb(key), { minLength: 1, maxLength: 8 }),
            statuses: fc.array(statusArb, { minLength: 1, maxLength: 8 }),
          }),
        ),
        ({ key, paths, statuses }) => {
          expect(checkScope(withStatus(paths, statuses), allRegular)).toEqual({ ok: true, key });
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('rejects a set with any path outside every key and lists each path not under the lone key', () => {
    fc.assert(
      fc.property(
        keyArb.chain((key) =>
          fc.record({
            key: fc.constant(key),
            own: fc.uniqueArray(ownPathArb(key), { minLength: 0, maxLength: 5 }),
            outside: fc.uniqueArray(outsidePathArb, { minLength: 1, maxLength: 5 }),
            statuses: fc.array(statusArb, { minLength: 1, maxLength: 4 }),
          }),
        ),
        ({ own, outside, statuses }) => {
          const verdict = checkScope(withStatus([...own, ...outside], statuses), allRegular);
          expect(verdict.ok).toBe(false);
          if (verdict.ok) return;
          expect(verdict.reason).toBe('outside-allowed');
          expect([...verdict.offending].sort()).toEqual([...outside].sort());
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('rejects files of two keys and lists every path not under the first key in sorted order', () => {
    fc.assert(
      fc.property(
        fc
          .uniqueArray(keyArb, { minLength: 2, maxLength: 4 })
          .chain((keys) =>
            fc.record({
              keys: fc.constant(keys),
              byKey: fc.tuple(
                ...keys.map((k) => fc.uniqueArray(ownPathArb(k), { minLength: 1, maxLength: 3 })),
              ),
              outside: fc.uniqueArray(outsidePathArb, { minLength: 0, maxLength: 3 }),
            }),
          ),
        ({ keys, byKey, outside }) => {
          const first = [...keys].sort()[0]!;
          const all = [...byKey.flat(), ...outside];
          const verdict = checkScope(withStatus(all, ['added']), allRegular);
          expect(verdict.ok).toBe(false);
          if (verdict.ok) return;
          expect(verdict.reason).toBe('multiple-keys');
          const underFirst = new Set(byKey[keys.indexOf(first)]);
          const expected = all.filter((p) => !underFirst.has(p));
          expect([...verdict.offending].sort()).toEqual([...expected].sort());
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('rejects a set with no key at all and names every path', () => {
    fc.assert(
      fc.property(fc.uniqueArray(outsidePathArb, { minLength: 1, maxLength: 6 }), (paths) => {
        const verdict = checkScope(withStatus(paths, ['modified']), allRegular);
        expect(verdict).toEqual({ ok: false, reason: 'outside-allowed', offending: paths });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('rejects an empty set', () => {
    expect(checkScope([], allRegular)).toEqual({ ok: false, reason: 'no-files', offending: [] });
  });
});
