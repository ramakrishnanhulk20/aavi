// Does not cover: real git, real files, the class map diff, the 200 character
// cut on long fields, or whether the real parser accepts a spec. Git, reads and
// the parser are fakes, and the parser returns a spec with only the fields used.

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { main, type GitRunner, type ScopeDeps } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';

const text = (max: number) => fc.stringMatching(new RegExp(`^[A-Za-z0-9][A-Za-z0-9 ]{0,${max - 1}}$`));

const specArb = fc.record({
  key: fc.constant('town'),
  testBuilding: fc.record({
    number: fc.stringMatching(/^[0-9]{1,6}$/),
    typedStreet: text(30),
    word: text(10),
    tail: text(30),
  }),
  publisherPage: fc.webUrl().filter((u) => u.length <= 60),
});

function depsFor(spec: unknown): ScopeDeps {
  const run: GitRunner = async () => ({
    outcome: 'ok',
    stdout: 'M\0packages/sources/sources/town.json\0',
  });
  return {
    run,
    parseSpec: () => spec as SourceSpec,
    readText: () => '{}',
    isRegularFile: () => true,
  };
}

async function runOnce(spec: unknown): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  const code = await main(['bot', 'bot', '/base', '/merge'], { out: (l) => lines.push(l) }, depsFor(spec));
  return { code, lines };
}

describe('agent-scope confirm lines', () => {
  // Property 27: The confirm lines are a pure, total function of the spec's own fields
  // **Validates: Requirements 16.1, 16.2, 16.3**
  it('prints the fixed template over the spec fields, the same every run, without changing the outcome', async () => {
    await fc.assert(
      fc.asyncProperty(specArb, async (spec) => {
        const first = await runOnce(spec);
        const second = await runOnce(spec);

        const b = spec.testBuilding;
        const building = `${b.number} ${b.typedStreet}, ${b.tail} the owner must confirm this is a public or commercial building, not a home`;
        const page = `${spec.publisherPage} the owner must confirm this page is the utility's own (C13)`;

        expect(first.code).toBe(0);
        expect(first.lines).toContain(building);
        expect(first.lines).toContain(page);
        expect(first.lines.indexOf(page)).toBe(first.lines.indexOf(building) + 1);
        expect(first.lines[first.lines.length - 1]).toBe('agent-scope: pass');

        expect(second).toEqual(first);
      }),
    );
  });
});
