// Does not cover: real git, real files, the class map diff, or what a spec
// error from the real parser says. Git and file reads are fakes here.

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { main, type GitRunner, type ScopeDeps } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';

const keyArb = fc.stringMatching(/^[a-z][a-z0-9]{0,31}$/);

function depsFor(key: string, specKey: string): ScopeDeps {
  const run: GitRunner = async () => ({
    outcome: 'ok',
    stdout: `M\0packages/sources/sources/${key}.json\0`,
  });
  return {
    run,
    parseSpec: () => ({ key: specKey }) as unknown as SourceSpec,
    readText: () => '{}',
    isRegularFile: () => true,
  };
}

describe('agent-scope key mismatch', () => {
  // Property 22: A spec key mismatch with the file's key always fails, naming path "key"
  // **Validates: Requirements 14.3**
  it('fails with exit 1 and path "key" when the spec key differs from the file key', async () => {
    await fc.assert(
      fc.asyncProperty(keyArb, keyArb, async (k, other) => {
        fc.pre(k !== other);
        const lines: string[] = [];
        const code = await main(['bot', 'bot', '/base', '/merge'], { out: (l) => lines.push(l) }, depsFor(k, other));
        expect(code).toBe(1);
        expect(lines).toContain('spec error at: "key"');
        expect(lines[lines.length - 1]).toBe('agent-scope: fail spec-invalid');
        expect(lines).not.toContain('agent-scope: pass');
      }),
    );
  });
});
