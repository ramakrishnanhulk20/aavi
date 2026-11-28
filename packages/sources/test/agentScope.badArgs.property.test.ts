// Covers only the argument-count and empty-argument gate of main. It does not
// cover the scope rules, the class map diff, or real git behaviour.

import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { main, type GitRunner, type ScopeDeps } from '../scripts/agent-scope.js';

const USAGE = 'usage: agent-scope <author> <bot-login> <base-checkout> <merge-checkout>';

function recordingDeps(): { deps: ScopeDeps; gitCalls: () => number; otherCalls: () => number } {
  let git = 0;
  let other = 0;
  const run: GitRunner = async () => {
    git++;
    return { outcome: 'failed' };
  };
  const deps: ScopeDeps = {
    run,
    parseSpec: () => {
      other++;
      throw new Error('not reached');
    },
    readText: () => {
      other++;
      return undefined;
    },
    isRegularFile: () => {
      other++;
      return false;
    },
  };
  return { deps, gitCalls: () => git, otherCalls: () => other };
}

const entry = fc.string({ maxLength: 12 });
const nonEmpty = fc.string({ minLength: 1, maxLength: 12 });

const badArgs = fc.oneof(
  // Wrong length, any contents.
  fc
    .array(entry, { maxLength: 9 })
    .filter((a) => a.length !== 4),
  // Right length with at least one empty entry.
  fc
    .tuple(fc.array(nonEmpty, { minLength: 4, maxLength: 4 }), fc.integer({ min: 0, max: 3 }))
    .map(([a, i]) => a.map((v, j) => (j === i ? '' : v))),
);

describe('agent-scope main, malformed arguments', () => {
  it('Property 28: bad arguments exit 2 with a usage line and no git call', async () => {
    // **Validates: Requirements 12.2**
    await fc.assert(
      fc.asyncProperty(badArgs, async (args) => {
        const { deps, gitCalls, otherCalls } = recordingDeps();
        const lines: string[] = [];
        const code = await main(args, { out: (l) => lines.push(l) }, deps);
        expect(code).toBe(2);
        expect(lines).toEqual([USAGE]);
        expect(gitCalls()).toBe(0);
        expect(otherCalls()).toBe(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('no arguments at all exits 2 with the usage line', async () => {
    const { deps, gitCalls } = recordingDeps();
    const lines: string[] = [];
    expect(await main([], { out: (l) => lines.push(l) }, deps)).toBe(2);
    expect(lines).toEqual([USAGE]);
    expect(gitCalls()).toBe(0);
  });
});
