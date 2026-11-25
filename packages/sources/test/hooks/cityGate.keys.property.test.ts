// Does not cover keys that have no file in sources/, bad key spellings, or a missing directory.
// It does not cover reading stdin or the real npm steps. The whole-flow test uses a temporary
// repository root with the spec files copied in, and a fake runner, so nothing is written under
// the real repository.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { findAcceptedKeys, runHookEvent } from '../../../../.kiro/hooks/scripts/city-gate.mjs';
import type { GateRunner, GateStep } from '../../../../.kiro/hooks/scripts/city-gate.mjs';
import { RUNS_HEAVY } from '../helpers/propertyConfig.js';

const sourcesDir = fileURLToPath(new URL('../../sources/', import.meta.url));
const repoRoot = mkdtempSync(join(tmpdir(), 'city-gate-keys-'));
mkdirSync(join(repoRoot, 'packages', 'sources', 'sources'), { recursive: true });
for (const name of readdirSync(sourcesDir).filter((n) => n.endsWith('.json'))) {
  copyFileSync(join(sourcesDir, name), join(repoRoot, 'packages', 'sources', 'sources', name));
}
afterAll(() => rmSync(repoRoot, { recursive: true, force: true }));

const realKeys = readdirSync(sourcesDir)
  .filter((name) => name.endsWith('.json'))
  .map((name) => name.slice(0, -'.json'.length))
  .sort();

const prefixes = ['', '/work/aavi/', 'E:/repos/aavi/', '../../', './'];
const style = fc.constantFrom('forward', 'back');
const shape = fc.constantFrom('top', 'nested', 'list');
const noise = fc.constantFrom(
  'packages/sources/src/specs.ts',
  'docs/security/threat-model.md',
  'packages/sources/sources/zz-not-a-real-city.json',
  'packages/sources/test/fixtures/akron/geocode.json',
  'README.md',
);

const entry = fc.record({
  key: fc.constantFrom(...realKeys),
  prefix: fc.constantFrom(...prefixes),
  style,
  before: fc.option(noise, { nil: undefined }),
  after: fc.option(noise, { nil: undefined }),
});

function render(e: { key: string; prefix: string; style: string; before?: string; after?: string }): string {
  const own = `${e.prefix}packages/sources/sources/${e.key}.json`;
  const text = e.style === 'back' ? own.replace(/\//g, '\\') : own;
  return [e.before, text, e.after].filter((part) => part !== undefined).join(' ');
}

function build(kind: string, paths: string[]): unknown {
  const fields = Object.fromEntries(paths.map((p, i) => [`path${i}`, p]));
  if (kind === 'top') return { tool_name: 'fsWrite', ...fields };
  if (kind === 'nested') return { tool_name: 'fsWrite', tool_input: fields };
  return { tool_name: 'fsWrite', tool_input: { paths } };
}

function firstAppearance(keys: string[]): string[] {
  return [...new Set(keys)];
}

describe('findAcceptedKeys finds the accepted key whatever the event looks like', () => {
  it('has real spec files to test against', () => {
    expect(realKeys.length).toBeGreaterThan(1);
  });

  // **Validates: Requirements 8.2, 8.3, 8.4, 8.7, 15.9**
  it('returns the distinct keys in first-appearance order', () => {
    fc.assert(
      fc.property(shape, fc.array(entry, { minLength: 1, maxLength: 8 }), (kind, entries) => {
        const event = build(kind, entries.map(render));
        const found = findAcceptedKeys(event, repoRoot);
        expect(found).toEqual(firstAppearance(entries.map((e) => e.key)));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // **Validates: Requirements 8.2, 8.3, 8.4, 8.7, 15.9**
  it('finds several paths inside one string, and ignores paths beside them that are not specs', () => {
    fc.assert(
      fc.property(fc.array(entry, { minLength: 1, maxLength: 6 }), (entries) => {
        const command = entries.map(render).join(' && ');
        const event = { tool_input: { command } };
        expect(findAcceptedKeys(event, repoRoot)).toEqual(firstAppearance(entries.map((e) => e.key)));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // **Validates: Requirements 8.2, 8.3, 8.4, 8.7, 15.9**
  it('runHookEvent gates each found key in order and lists them on line 3 of the report', async () => {
    await fc.assert(
      fc.asyncProperty(shape, fc.array(entry, { minLength: 1, maxLength: 6 }), async (kind, entries) => {
        const expected = firstAppearance(entries.map((e) => e.key));
        const gated: string[] = [];
        const steps: string[] = [];
        const runner: GateRunner = async (step: GateStep) => {
          steps.push(step.name);
          if (step.name === 'gate') gated.push(step.args[3]);
          return { code: 0, output: 'gate: pass\n', timedOut: false };
        };
        const eventText = JSON.stringify(build(kind, entries.map(render)));
        const result = await runHookEvent(eventText, repoRoot, runner, {}, () => new Date(0));
        expect(result.code).toBe(0);
        expect(gated).toEqual(expected);
        expect(steps[0]).toBe('build');
        expect(steps[steps.length - 1]).toBe('test');
        const report = readFileSync(join(repoRoot, '.city-gate', 'report.txt'), 'utf8').split('\n');
        expect(report[0]).toBe('city gate: pass');
        expect(report[2]).toBe('keys: ' + expected.join(' '));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // **Validates: Requirements 8.2, 8.3, 8.4, 8.7, 15.9**
  it('returns nothing when only other paths appear', () => {
    fc.assert(
      fc.property(fc.array(noise, { maxLength: 6 }), (paths) => {
        expect(findAcceptedKeys(build('nested', paths), repoRoot)).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
