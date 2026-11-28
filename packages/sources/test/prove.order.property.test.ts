// Does not cover what a block prints for a source that answers, the building table, or the exit code.
// The registry is swapped for a map the test fills with invented keys that have no building, so no block calls a server.
// A second case runs the real registry against a server that always fails.
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { main } from '../scripts/prove.js';
import { specs as realSpecs } from '../src/specs.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const registry = vi.hoisted(() => ({ live: new Map<string, unknown>() }));

vi.mock('../src/index.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/index.js')>();
  return { ...real, specs: registry.live };
});

const anySpec = realSpecs.values().next().value!;

// Invented keys start with "zz-" so none can match a real building.
const keyList = fc.uniqueArray(
  fc.stringMatching(/^zz-[a-z0-9]{1,8}$/),
  { minLength: 1, maxLength: 12 },
);

// Block starts are the summary lines, which hold one line per source in run order.
function summaryKeys(out: readonly string[]): string[] {
  return out
    .filter((l) => /^zz-[a-z0-9]+\t(pass|fail)$/.test(l))
    .map((l) => l.split('\t')[0]!);
}

describe('prove block order', () => {
  it('runs one block per key in registry order, then the demo block', async () => {
    // Property 14. Validates: Requirements 8.2
    await fc.assert(
      fc.asyncProperty(keyList, async (keys) => {
        registry.live.clear();
        for (const key of keys) registry.live.set(key, anySpec);
        const fake = createFakeFetch(() => ({ fault: 'server-error' }));
        const out: string[] = [];
        await main([], { out: (l) => out.push(l), err: () => undefined }, { fetch: fake.fetch });

        const blocks = out.filter((l) => l.endsWith('\tfail\tno-building')).map((l) => l.split('\t')[0]);
        expect(blocks).toEqual(keys);
        expect(summaryKeys(out)).toEqual(keys);

        const lastBlock = out.lastIndexOf(`${keys.at(-1)}\tfail\tno-building`);
        const firstSummary = out.indexOf(`${keys[0]}\tfail`);
        const firstDemo = out.findIndex((l) => l.startsWith('demo '));
        expect(lastBlock).toBeLessThan(firstSummary);
        expect(firstSummary).toBeLessThan(firstDemo);
        expect(out.at(-2)).toBe('demo: fail');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('keeps the real registry order in the summary lines', async () => {
    registry.live.clear();
    for (const [key, spec] of realSpecs) registry.live.set(key, spec);
    const fake = createFakeFetch(() => ({ fault: 'server-error' }));
    const out: string[] = [];
    await main([], { out: (l) => out.push(l), err: () => undefined }, { fetch: fake.fetch });
    const keys = [...realSpecs.keys()];
    const summary = out.filter((l) => /^[a-z0-9-]+\t(pass|fail)$/.test(l) && keys.includes(l.split('\t')[0]!));
    expect(summary.map((l) => l.split('\t')[0])).toEqual(keys);
  });
});
