// Does not cover: real git, real files, the real spec parser, the class map
// diff text, or bad arguments. Git and file reads are fakes here.

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { main, type GitRunResult, type ScopeDeps } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';

const keyArb = fc.stringMatching(/^[a-z][a-z0-9]{0,31}$/);

type Scenario =
  | { kind: 'pass'; key: string }
  | { kind: 'no-files' }
  | { kind: 'outside'; name: string }
  | { kind: 'parse-failure'; key: string }
  | { kind: 'key-mismatch'; key: string; other: string }
  | { kind: 'spec-missing'; key: string }
  | { kind: 'git-fault'; fault: 'timeout' | 'output-cap' | 'failed' | 'throws' | 'odd-output' }
  | { kind: 'non-agent'; author: string };

const scenarioArb: fc.Arbitrary<Scenario> = fc.oneof(
  keyArb.map((key): Scenario => ({ kind: 'pass', key })),
  fc.constant<Scenario>({ kind: 'no-files' }),
  fc.stringMatching(/^[a-z]{1,10}$/).map((name): Scenario => ({ kind: 'outside', name })),
  keyArb.map((key): Scenario => ({ kind: 'parse-failure', key })),
  fc.tuple(keyArb, keyArb).filter(([a, b]) => a !== b).map(([key, other]): Scenario => ({ kind: 'key-mismatch', key, other })),
  keyArb.map((key): Scenario => ({ kind: 'spec-missing', key })),
  fc
    .constantFrom('timeout', 'output-cap', 'failed', 'throws', 'odd-output' as const)
    .map((fault): Scenario => ({ kind: 'git-fault', fault })),
  fc.stringMatching(/^[a-z]{1,10}$/).map((author): Scenario => ({ kind: 'non-agent', author })),
);

const goodSpec = (key: string): SourceSpec =>
  ({
    key,
    publisherPage: 'https://example.org/lead',
    testBuilding: { number: '1', typedStreet: 'Main St', tail: 'Town' },
  }) as unknown as SourceSpec;

function build(s: Scenario): { argv: string[]; deps: ScopeDeps } {
  const argv = ['bot', 'bot', '/base', '/merge'];
  const diff = (key: string): GitRunResult => ({ outcome: 'ok', stdout: `M\0packages/sources/sources/${key}.json\0` });
  const base: ScopeDeps = {
    run: async () => ({ outcome: 'ok', stdout: '' }),
    parseSpec: () => goodSpec('x'),
    readText: () => '{}',
    isRegularFile: () => true,
  };
  switch (s.kind) {
    case 'pass':
      return { argv, deps: { ...base, run: async () => diff(s.key), parseSpec: () => goodSpec(s.key) } };
    case 'no-files':
      return { argv, deps: base };
    case 'outside':
      return { argv, deps: { ...base, run: async () => ({ outcome: 'ok', stdout: `M\0${s.name}.txt\0` }) } };
    case 'parse-failure':
      return {
        argv,
        deps: {
          ...base,
          run: async () => diff(s.key),
          parseSpec: () => {
            throw Object.assign(new Error('bad'), { field: 'name' });
          },
        },
      };
    case 'key-mismatch':
      return { argv, deps: { ...base, run: async () => diff(s.key), parseSpec: () => goodSpec(s.other) } };
    case 'spec-missing':
      return { argv, deps: { ...base, run: async () => diff(s.key), readText: () => undefined } };
    case 'git-fault': {
      const run = async (): Promise<GitRunResult> => {
        if (s.fault === 'throws') throw new Error('boom');
        if (s.fault === 'odd-output') return { outcome: 'ok', stdout: 'M\0' };
        return { outcome: s.fault };
      };
      return { argv, deps: { ...base, run } };
    }
    case 'non-agent':
      return { argv: [s.author + 'x', 'bot', '/base', '/merge'], deps: base };
  }
}

describe('agent-scope exit codes', () => {
  // Property 30: The exit code and final line always agree with the pass/fail outcome
  // **Validates: Requirements 17.1, 17.2**
  it('exits 0 only on a pass line or the non-agent line, and 1 only on a fail line', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (scenario) => {
        const { argv, deps } = build(scenario);
        const lines: string[] = [];
        const code = await main(argv, { out: (l) => lines.push(l) }, deps);
        const last = lines[lines.length - 1];
        const passing = last === 'agent-scope: pass' || last === 'agent-scope: not an agent pull request';
        expect(code === 0).toBe(passing);
        expect(code === 1).toBe(last !== undefined && last.startsWith('agent-scope: fail'));
        expect([0, 1]).toContain(code);
        expect(code === 0).toBe(scenario.kind === 'pass' || scenario.kind === 'non-agent');
      }),
    );
  });
});
