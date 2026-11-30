// Does not cover the real npm steps, the report body text, the 200-character cut, secret scrubbing,
// or the script's main (stdin and process exit). The runner and clock are fakes. Every run uses its
// own new empty folder under one parent, which is deleted once at the end.
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runHookEvent } from '../../../../.kiro/hooks/scripts/city-gate.mjs';
import { RUNS_HEAVY } from '../helpers/propertyConfig.js';
import { runFolders } from '../helpers/runFolders.js';

const realSources = fileURLToPath(new URL('../../sources/', import.meta.url));
const realKeys = readdirSync(realSources)
  .filter((name) => name.endsWith('.json'))
  .map((name) => name.slice(0, -'.json'.length));

type Outcome = 'pass' | 'fail' | 'timeout';
type EventKind = 'keys' | 'no-key' | 'invalid-json';
type StepCall = { name: string; args: string[]; cwd: string };

const outcome = fc.constantFrom<Outcome>('pass', 'fail', 'timeout');
const scenario = fc.record({
  kind: fc.constantFrom<EventKind>('keys', 'keys', 'keys', 'no-key', 'invalid-json'),
  keys: fc.uniqueArray(fc.constantFrom(...realKeys), { minLength: 0, maxLength: 3 }),
  outcomes: fc.array(outcome, { minLength: 5, maxLength: 5 }),
  failWrite: fc.boolean(),
});

function eventText(kind: EventKind, keys: string[]): string {
  if (kind === 'invalid-json') return '{"path": ';
  if (kind === 'no-key') return JSON.stringify({ path: 'packages/sources/src/answer.ts' });
  return JSON.stringify({ files: keys.map((key) => `packages/sources/sources/${key}.json`) });
}

const folders = runFolders('aavi-city-gate-report-');

function makeRepo(keys: string[], failWrite: boolean): string {
  const root = folders.next();
  mkdirSync(join(root, 'packages', 'sources', 'sources'), { recursive: true });
  for (const key of realKeys) {
    if (keys.includes(key)) {
      cpSync(join(realSources, `${key}.json`), join(root, 'packages', 'sources', 'sources', `${key}.json`));
    }
  }
  // A plain file where the report folder belongs makes every report write fail.
  if (failWrite) writeFileSync(join(root, '.city-gate'), 'blocked');
  return root;
}

describe('Property 16: line 1 of the report always agrees with the exit code', () => {
  beforeAll(async () => {
    await folders.open();
  });
  afterAll(async () => {
    await folders.close();
  });

  it('names pass, nothing gated or the first failing step exactly as the code says', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async ({ kind, keys, outcomes, failWrite }) => {
        const root = makeRepo(keys, failWrite);
        const calls: { name: string; outcome: Outcome }[] = [];
        const runStep = async (step: StepCall) => {
          const result = outcomes[calls.length % outcomes.length];
          calls.push({ name: step.name, outcome: result });
          if (result === 'pass') return { code: 0, output: 'ok\n', timedOut: false };
          if (result === 'timeout') return { code: 1, output: 'slow\n', timedOut: true };
          return { code: 1, output: 'broken\n', timedOut: false };
        };
        const now = () => new Date('2025-01-02T03:04:05.000Z');

        const effectiveKeys = kind === 'keys' ? keys : [];
        const result = await runHookEvent(eventText(kind, keys), root, runStep, {}, now);

        const firstFailure = calls.find((call) => call.outcome !== 'pass');
        expect(calls.length).toBeLessThanOrEqual(effectiveKeys.length + 2);
        if (effectiveKeys.length === 0) expect(calls).toEqual([]);
        if (firstFailure) expect(calls[calls.length - 1]).toBe(firstFailure);

        if (failWrite) {
          expect(result).toEqual({ code: 1, stdout: '', stderr: 'report: not written' });
          return;
        }
        expect(result.code === 0 || result.code === 1).toBe(true);
        if (effectiveKeys.length === 0) {
          expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
        } else if (firstFailure) {
          expect(result.code).toBe(1);
          expect(result.stdout).toBe('');
          expect(result.stderr.startsWith(`step: ${firstFailure.name}`)).toBe(true);
        } else {
          expect(result.code).toBe(0);
          expect(result.stderr).toBe('');
        }

        const first = readReportLine(root);
        if (effectiveKeys.length === 0) expect(first).toBe('city gate: nothing gated');
        else if (firstFailure) expect(first).toBe(`city gate: fail ${firstFailure.name}`);
        else expect(first).toBe('city gate: pass');

        expect(first === 'city gate: pass' || first === 'city gate: nothing gated').toBe(
          result.code === 0,
        );
        expect(/^city gate: fail (build|gate|test)$/.test(first)).toBe(result.code === 1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

function readReportLine(root: string): string {
  return readFileSync(join(root, '.city-gate', 'report.txt'), 'utf8').split('\n')[0];
}
