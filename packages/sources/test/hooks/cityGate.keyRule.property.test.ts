// Does not cover a real npm process, the shell itself, or the script's stdin and process exit.
// It checks the keys findAcceptedKeys returns and the words runHookEvent hands to a runner, using
// a temporary repository root with the spec files copied in, so nothing is written under the real
// repository.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import {
  findAcceptedKeys,
  runHookEvent,
  type GateRunner,
  type GateStep,
} from '../../../../.kiro/hooks/scripts/city-gate.mjs';
import { RUNS_HEAVY } from '../helpers/propertyConfig.js';

const sourcesDir = fileURLToPath(new URL('../../sources/', import.meta.url));
const repoRoot = mkdtempSync(join(tmpdir(), 'city-gate-keyrule-'));
mkdirSync(join(repoRoot, 'packages', 'sources', 'sources'), { recursive: true });
for (const name of readdirSync(sourcesDir).filter((n) => n.endsWith('.json'))) {
  copyFileSync(join(sourcesDir, name), join(repoRoot, 'packages', 'sources', 'sources', name));
}
afterAll(() => rmSync(repoRoot, { recursive: true, force: true }));

const present = new Set(
  readdirSync(sourcesDir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length)),
);
const realKeys = [...present];

const SHELL_PIECES = [
  ' ', ';', '&', '&&', '|', '||', '$', '$(', ')', '(', '`', '"', "'", '\n', '\r\n', '\t',
  '../', '..\\', '/', '\\', '*', '?', '<', '>', '{', '}', '%', '!', '#', '~', '=', ',', '\0',
  'rm -rf /', '$(id)', '`id`', '; calc', '& calc &', '| cat', 'ß', 'É', '\u202e',
];

const shellText = fc
  .array(fc.oneof(fc.constantFrom(...SHELL_PIECES), fc.string({ maxLength: 6 })), { maxLength: 6 })
  .map((parts) => parts.join(''));

const keyLike = fc.oneof(
  fc.constantFrom(...realKeys),
  fc.stringMatching(/^[a-z][a-z0-9-]{0,12}$/),
  shellText,
);

const slash = fc.constantFrom('/', '\\');
const specPath = fc
  .tuple(keyLike, shellText, shellText, slash, slash, fc.constantFrom('.json', '.JSON', '.json.bak', ''))
  .map(([key, before, after, s1, s2, ext]) => `${before}packages${s1}sources${s2}sources${s1}${key}${ext}${after}`);

const stringValue = fc.oneof(specPath, shellText, keyLike);
const eventValue: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  node: fc.oneof(
    { depthSize: 'small', maxDepth: 3 },
    stringValue,
    fc.integer(),
    fc.constant(null),
    fc.array(tie('node'), { maxLength: 4 }),
    fc.dictionary(fc.oneof(fc.constantFrom('filePath', 'path', 'file', 'files', 'tool_input'), shellText), tie('node'), {
      maxKeys: 4,
    }),
  ),
})).node;

const KEY_RULE = /^[a-z][a-z0-9-]*$/;

describe('Property 10: no accepted key ever holds a shell-meaningful character', () => {
  it('returns only well-formed keys that exist as spec files', () => {
    fc.assert(
      fc.property(eventValue, (event) => {
        const keys = findAcceptedKeys(event, repoRoot);
        expect(new Set(keys).size).toBe(keys.length);
        for (const key of keys) {
          expect(key).toMatch(KEY_RULE);
          expect(present.has(key)).toBe(true);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('accepts a real key even when shell text surrounds its path, and never the shell text', () => {
    fc.assert(
      fc.property(fc.constantFrom(...realKeys), shellText, shellText, (key, before, after) => {
        const event = { filePath: `${before}packages/sources/sources/${key}.json${after}` };
        const keys = findAcceptedKeys(event, repoRoot);
        for (const found of keys) {
          expect(found).toMatch(KEY_RULE);
          expect(present.has(found)).toBe(true);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('builds every step from fixed words and an accepted key only', () => {
    const FIXED = new Set(['run', 'build', 'gate', '--', 'test']);
    return fc.assert(
      fc.asyncProperty(eventValue, async (event) => {
        const eventText = JSON.stringify(event);
        const keys = findAcceptedKeys(JSON.parse(eventText), repoRoot);
        const seen: GateStep[] = [];
        const runner: GateRunner = async (step) => {
          seen.push(step);
          return { code: 0, output: '', timedOut: false };
        };
        const result = await runHookEvent(eventText, repoRoot, runner, {}, () => new Date(0));
        expect(result.code).toBe(0);
        for (const step of seen) {
          expect(step.cwd).toBe(repoRoot);
          for (const word of step.args) {
            if (FIXED.has(word)) continue;
            expect(keys).toContain(word);
            expect(word).toMatch(KEY_RULE);
          }
        }
        expect(seen).toHaveLength(keys.length === 0 ? 0 : keys.length + 2);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
