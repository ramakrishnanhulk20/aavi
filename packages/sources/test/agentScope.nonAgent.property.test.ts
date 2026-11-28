// Does not cover: real git, real files, empty arguments (those are a usage
// error, exit 2), or the scope checks that run after the author matches.
// The git runner here only records calls.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { main, type GitRunner, type ScopeDeps } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';

const loginArb = fc.stringMatching(/^[A-Za-z][A-Za-z0-9-]{0,38}(\[bot\])?$/);
const spaceArb = fc.constantFrom(' ', '\t', '\n', '\r', '\u00a0', '\u2003', '\ufeff');

// An author that is never equal to the login: a case variant, a whitespace
// variant, or an unrelated string.
function authorsFor(login: string): fc.Arbitrary<string> {
  const swapped = login.split('').map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join('');
  return fc.oneof(
    fc.constant(swapped),
    fc.constant(login.toUpperCase()),
    fc.constant(login.toLowerCase()),
    spaceArb.map((s) => `${s}${login}`),
    spaceArb.map((s) => `${login}${s}`),
    spaceArb.map((s) => `${s}${login}${s}`),
    fc.string({ minLength: 1, maxLength: 60 }),
  );
}

function recordingDeps(calls: string[][]): ScopeDeps {
  const run: GitRunner = async (args) => {
    calls.push([...args]);
    return { outcome: 'ok', stdout: '' };
  };
  return {
    run,
    parseSpec: () => ({}) as unknown as SourceSpec,
    readText: () => undefined,
    isRegularFile: () => true,
  };
}

describe('agent-scope non-agent author', () => {
  // Property 29: A non-agent author always short-circuits cleanly
  // **Validates: Requirements 12.3, 12.4**
  it('prints the not-an-agent message, exits 0 and runs no git command', async () => {
    await fc.assert(
      fc.asyncProperty(
        loginArb.chain((login) => authorsFor(login).map((author) => ({ login, author }))),
        async ({ login, author }) => {
          fc.pre(author !== login && author !== '');
          const calls: string[][] = [];
          const lines: string[] = [];
          const code = await main([author, login, '/base', '/merge'], { out: (l) => lines.push(l) }, recordingDeps(calls));
          expect(code).toBe(0);
          expect(lines).toEqual(['agent-scope: not an agent pull request']);
          expect(calls).toHaveLength(0);
        },
      ),
    );
  });
});
