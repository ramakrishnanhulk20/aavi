// Does not cover the printed lines, the Accuracy_Files, a failed space read or any real network call.
// The Feed draw, the matcher and the Geocoder are scripted. runAccuracy is the real code.
// Rows come from the recorded Detroit fixture, so no home address is written in this file.
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

import { DRAW_FAILURE_REASONS, runAccuracy } from '../scripts/accuracy.js';
import type { DrawFailureReason } from '../scripts/accuracy.js';
import { ROW_ID_PROPERTY, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const recordedRow: Record<string, unknown> = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/feed-candidates-2-woodward.json', import.meta.url)), 'utf8'),
).features[0].attributes;
const readableRow: FeedRow = { ...recordedRow, [ROW_ID_PROPERTY]: '719' };

type Step = 'unresolved' | 'lookup-fails' | 'error' | DrawFailureReason;

const step = fc.constantFrom<Step>('unresolved', 'unresolved', 'lookup-fails', 'error', ...DRAW_FAILURE_REASONS);
const isFailure = (s: Step): boolean => s !== 'unresolved' && s !== 'lookup-fails';
const reasonOf = (s: Step): DrawFailureReason => (s === 'error' ? 'feed-error' : (s as DrawFailureReason));
const capOf = (count: number): number => Math.max(3, Math.ceil(count * 0.1));

function script_(steps: readonly Step[]): void {
  script.queryRowAt.mockReset();
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: steps.length, first: 0 });
  for (const s of steps) {
    if (s === 'unresolved') script.queryRowAt.mockResolvedValueOnce({ kind: 'unresolved' });
    else if (s === 'lookup-fails') script.queryRowAt.mockResolvedValueOnce({ kind: 'row', row: readableRow });
    else if (s === 'error') script.queryRowAt.mockResolvedValueOnce({ kind: 'error' });
    else script.queryRowAt.mockResolvedValueOnce({ kind: 'failed', reason: s });
  }
}

beforeEach(() => {
  for (const mock of Object.values(script)) mock.mockReset();
  script.geocode.mockResolvedValue({ ok: true, matches: [] });
  script.matchAddress.mockResolvedValue({ state: 'source-unavailable' });
  script.queryRowById.mockResolvedValue({ kind: 'row', row: readableRow });
});

describe('Property 25: a failed draw is counted by its reason', () => {
  /**
   * **Validates: Requirements 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.8, 23.9**
   */
  it('counts each failure under its reason, goes on up to the cap and stops at the first failure above it', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 40 }), async (steps) => {
        script_(steps);
        const cap = capOf(steps.length);
        const run = runAccuracy(detroitSpec, steps.length, { randomInt: () => 0 });

        let failures = 0;
        let stoppedAt = -1;
        for (let i = 0; i < steps.length; i += 1) {
          if (isFailure(steps[i] as Step)) failures += 1;
          if (failures > cap) {
            stoppedAt = i;
            break;
          }
        }

        if (stoppedAt >= 0) {
          await expect(run).rejects.toMatchObject({ kind: 'too-many-failed-draws' });
          expect(script.queryRowAt).toHaveBeenCalledTimes(stoppedAt + 1);
          return;
        }

        const counts = await run;
        expect(script.queryRowAt).toHaveBeenCalledTimes(steps.length);
        for (const reason of DRAW_FAILURE_REASONS) {
          expect(counts.drawFailures[reason]).toBe(steps.filter((s) => isFailure(s) && reasonOf(s) === reason).length);
        }
        expect(counts.drawFailuresTotal).toBe(failures);
        expect(counts.drawn).toBe(steps.length - failures);
        expect(counts.drawn + counts.drawFailuresTotal).toBe(steps.length);
        expect(counts.verdict).toBe('pass');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('never counts a failed draw in an outcome, and never counts a failed lookup as a failed draw', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 40 }), async (steps) => {
        script_(steps);
        const failures = steps.filter(isFailure).length;
        if (failures > capOf(steps.length)) return;
        const counts = await runAccuracy(detroitSpec, steps.length, { randomInt: () => 0 });
        const lookups = steps.filter((s) => s === 'lookup-fails').length;
        const unresolved = steps.filter((s) => s === 'unresolved').length;
        expect(counts.unresolved).toBe(unresolved);
        expect(counts.nonAnswerCounts['source-unavailable']).toBe(lookups);
        expect(counts.sameRecord + counts.wrongRecord + counts.answered + counts.visitorCouldNotPick).toBe(0);
        expect(counts.drawFailuresTotal).toBe(failures);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
