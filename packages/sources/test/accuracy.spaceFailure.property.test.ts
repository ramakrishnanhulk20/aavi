// Does not cover a failed row draw, the Failed_Draw_Cap, the wrong-record line or any real network call.
// The Feed space read is scripted. runAccuracy and main are the real code.
import fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const script = vi.hoisted(() => ({
  matchAddress: vi.fn(),
  geocode: vi.fn(),
  querySampleSpace: vi.fn(),
  queryRowAt: vi.fn(),
  queryRowById: vi.fn(),
}));

vi.mock('../src/lookup.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lookup.js')>()),
  matchAddress: script.matchAddress,
}));
vi.mock('../src/geocode.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/geocode.js')>()),
  geocode: script.geocode,
}));
vi.mock('../src/feed.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/feed.js')>()),
  querySampleSpace: script.querySampleSpace,
  queryRowAt: script.queryRowAt,
  queryRowById: script.queryRowById,
}));

import { main, runAccuracy } from '../scripts/accuracy.js';
import { detroitSpec } from '../src/index.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

beforeEach(() => {
  for (const mock of Object.values(script)) mock.mockReset();
});

const spaceFailure = fc.oneof(
  fc.constantFrom('timeout', 'transport-limit', 'bad-shape').map((reason) => ({ result: { kind: 'failed', reason }, reason })),
  fc.constant({ result: { kind: 'error' }, reason: 'feed-error' }),
);

describe('Property 26: a failed space read ends the city at once', () => {
  /**
   * **Validates: Requirements 23.7**
   */
  it('throws the reason, draws no row and counts no Draw_Failure', async () => {
    await fc.assert(
      fc.asyncProperty(spaceFailure, fc.integer({ min: 1, max: 500 }), async ({ result, reason }, count) => {
        for (const mock of Object.values(script)) mock.mockReset();
        script.querySampleSpace.mockResolvedValue(result);
        await expect(runAccuracy(detroitSpec, count, { randomInt: () => 0 })).rejects.toMatchObject({ kind: reason });
        expect(script.querySampleSpace).toHaveBeenCalledTimes(1);
        expect(script.queryRowAt).not.toHaveBeenCalled();
        expect(script.queryRowById).not.toHaveBeenCalled();
        expect(script.matchAddress).not.toHaveBeenCalled();
        expect(script.geocode).not.toHaveBeenCalled();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('prints the zero draws-failed lines, then error: <reason>, and the city does not finish', async () => {
    await fc.assert(
      fc.asyncProperty(spaceFailure, fc.integer({ min: 1, max: 500 }), async ({ result, reason }, count) => {
        for (const mock of Object.values(script)) mock.mockReset();
        script.querySampleSpace.mockResolvedValue(result);
        const rows = 1 + (count % 100);
        const out: string[] = [];
        const err: string[] = [];
        const code = await main(['detroit', String(rows)], { out: (l) => out.push(l), err: (l) => err.push(l) }, {});
        expect(code).toBe(1);
        expect(err).toEqual([`error: ${reason}`]);
        expect(out).toEqual([
          'detroit draws failed timeout 0',
          'detroit draws failed transport-limit 0',
          'detroit draws failed feed-error 0',
          'detroit draws failed bad-shape 0',
          'detroit draws failed 0',
        ]);
        expect(script.queryRowAt).not.toHaveBeenCalled();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
