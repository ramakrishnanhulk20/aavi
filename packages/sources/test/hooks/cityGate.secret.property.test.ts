// Does not cover the real runner (makeRunner), which needs a spawned npm process, or the script's
// main. It covers runGateForKey and runHookEvent with a fake runner, and passes the environment as
// an argument so process.env is never touched. runHookEvent runs in a temporary repository root,
// so the report file is never written under the real repository.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { runGateForKey, runHookEvent } from '../../../../.kiro/hooks/scripts/city-gate.mjs';
import type { GateRunner, GateStep, StepResult } from '../../../../.kiro/hooks/scripts/city-gate.mjs';
import { RUNS_HEAVY } from '../helpers/propertyConfig.js';

const ROOT = 'repo-root';
const tempRoot = mkdtempSync(join(tmpdir(), 'city-gate-secret-'));
mkdirSync(join(tempRoot, 'packages', 'sources', 'sources'), { recursive: true });
writeFileSync(join(tempRoot, 'packages', 'sources', 'sources', 'akron.json'), '{}');
afterAll(() => rmSync(tempRoot, { recursive: true, force: true }));
const EVENT = JSON.stringify({ path: 'packages/sources/sources/akron.json' });
const OTHER_VALUE = 'ZZother-env-value-QQ';

const secretValue = fc.stringMatching(/^[A-Za-z0-9]{12,40}$/);
const filler = fc.string({ maxLength: 60 });

// Text with the secret planted a random number of times, plus cut-off pieces of it next to the
// whole value, so removing one copy could join pieces into another.
function planted(secret: string) {
  const piece = fc.oneof(
    filler,
    fc.constant(secret),
    fc.constant('\n'),
    fc.nat({ max: secret.length }).map((n) => secret.slice(0, n)),
    fc.nat({ max: secret.length }).map((n) => secret.slice(n)),
  );
  return fc.array(piece, { maxLength: 30 }).map((parts) => parts.join(''));
}

type Failing = 'build' | 'gate' | 'test' | 'none';

function fakeRunner(outputs: Record<string, string>, failing: Failing, timedOut: boolean): GateRunner {
  return async (step: GateStep): Promise<StepResult> => {
    const bad = step.name === failing;
    return {
      code: bad && !timedOut ? 1 : 0,
      output: outputs[step.name] ?? '',
      timedOut: bad && timedOut,
    };
  };
}

const scenario = fc
  .record({ secret: secretValue })
  .chain(({ secret }) =>
    fc.record({
      secret: fc.constant(secret),
      build: planted(secret),
      gate: planted(secret),
      test: planted(secret),
      failing: fc.constantFrom<Failing>('build', 'gate', 'test', 'none'),
      timedOut: fc.boolean(),
    }),
  );

describe('Property 12: a matching secret value never appears in the hook output', () => {
  it('never prints the planted token, for a passing report or a failing step', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const env = { SOCRATA_APP_TOKEN: s.secret, OTHER: OTHER_VALUE };
        const runner = fakeRunner({ build: s.build, gate: s.gate, test: s.test }, s.failing, s.timedOut);
        const result = await runGateForKey('akron', ROOT, runner, {}, env);
        const text = result.ok ? result.report : result.message;
        expect(text).not.toContain(s.secret);
        expect(text).not.toContain(OTHER_VALUE);
        expect(result.ok).toBe(s.failing === 'none');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('keeps the planted token out of standard output, standard error and the report file', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const env = { SOCRATA_APP_TOKEN: s.secret, OTHER: OTHER_VALUE };
        const runner = fakeRunner({ build: s.build, gate: s.gate, test: s.test }, s.failing, s.timedOut);
        const result = await runHookEvent(EVENT, tempRoot, runner, env, () => new Date(0));
        const report = readFileSync(join(tempRoot, '.city-gate', 'report.txt'), 'utf8');
        for (const text of [result.stdout, result.stderr, report]) {
          expect(text).not.toContain(s.secret);
          expect(text).not.toContain(OTHER_VALUE);
        }
        expect(result.code).toBe(s.failing === 'none' ? 0 : 1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('prints no environment value that the step output did not contain', async () => {
    await fc.assert(
      fc.asyncProperty(
        secretValue,
        fc.string({ maxLength: 200 }).filter((t) => !t.includes('ZZ')),
        fc.constantFrom<Failing>('build', 'gate', 'test', 'none'),
        async (secret, output, failing) => {
          const env = { SOCRATA_APP_TOKEN: secret, OTHER: OTHER_VALUE, EMPTY: undefined };
          const runner = fakeRunner({ build: output, gate: output, test: output }, failing, false);
          const result = await runGateForKey('akron', ROOT, runner, {}, env);
          const text = result.ok ? result.report : result.message;
          expect(text).not.toContain(secret);
          expect(text).not.toContain(OTHER_VALUE);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('still returns the output around a token when the token is unset or empty', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[a-z ]{1,40}$/),
        fc.constantFrom<string | undefined>(undefined, ''),
        async (output, token) => {
          const runner = fakeRunner({ gate: output }, 'none', false);
          const result = await runGateForKey('akron', ROOT, runner, {}, { SOCRATA_APP_TOKEN: token });
          expect(result).toEqual({ ok: true, report: output });
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
