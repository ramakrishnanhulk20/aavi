// Does not cover: reading changed files from git, the class map diff, or the
// command output. Only checkScope's verdict on a deleted spec file.

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { checkScope, type ChangedFile, type ChangedFileStatus } from '../scripts/agent-scope.js';

const keyArb = fc.stringMatching(/^[a-z][a-z0-9]{0,31}$/);
const statusArb = fc.constantFrom<ChangedFileStatus>('added', 'modified', 'deleted', 'type-changed');
const segmentArb = fc.stringMatching(/^[A-Za-z0-9._-]{1,12}$/);

// Files inside Allowed_Paths(key) that are not the spec file itself.
const fixtureFileArb = (key: string): fc.Arbitrary<ChangedFile> =>
  fc.record({
    path: fc
      .array(segmentArb, { minLength: 1, maxLength: 3 })
      .map((parts) => `packages/sources/test/fixtures/${key}/${parts.join('/')}`),
    status: statusArb,
  });

const anyFileArb: fc.Arbitrary<ChangedFile> = fc.record({
  path: fc.oneof(
    fc.array(segmentArb, { minLength: 1, maxLength: 4 }).map((p) => p.join('/')),
    fc.tuple(keyArb, segmentArb).map(([k, s]) => `packages/sources/test/fixtures/${k}/${s}`),
    keyArb.map((k) => `packages/sources/sources/${k}.json`),
  ),
  status: statusArb,
});

function placeSpecDeletion(others: ChangedFile[], spec: ChangedFile, at: number): ChangedFile[] {
  const files = [...others];
  files.splice(at % (files.length + 1), 0, spec);
  return files;
}

// Property 19: Deleting the spec file always fails, regardless of what else changed.
// **Validates: Requirements 13.5**
describe('Property 19: Deleting the spec file always fails, regardless of what else changed', () => {
  it('fails with spec-deleted and names the spec path when every other file is allowed', () => {
    fc.assert(
      fc.property(
        keyArb.chain((key) =>
          fc.record({
            key: fc.constant(key),
            others: fc.array(fixtureFileArb(key), { maxLength: 8 }),
            at: fc.nat(),
          }),
        ),
        fc.boolean(),
        ({ key, others, at }, regular) => {
          const specPath = `packages/sources/sources/${key}.json`;
          const files = placeSpecDeletion(others, { path: specPath, status: 'deleted' }, at);
          const verdict = checkScope(files, () => regular);
          expect(verdict.ok).toBe(false);
          if (!verdict.ok) {
            expect(verdict.reason).toBe('spec-deleted');
            expect(verdict.offending).toContain(specPath);
          }
        },
      ),
    );
  });

  it('never passes when the spec file is deleted, whatever else changed', () => {
    fc.assert(
      fc.property(
        keyArb,
        fc.array(anyFileArb, { maxLength: 8 }),
        fc.nat(),
        fc.boolean(),
        (key, others, at, regular) => {
          const specPath = `packages/sources/sources/${key}.json`;
          const files = placeSpecDeletion(others, { path: specPath, status: 'deleted' }, at);
          expect(checkScope(files, () => regular).ok).toBe(false);
        },
      ),
    );
  });
});
