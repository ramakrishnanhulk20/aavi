// Does not cover a finished city's report, the Accuracy_Files, the --all total line or any real network call.
// The Feed reads, the matcher and the Geocoder are scripted. main and runAccuracy are the real code.
// The planted address comes from the recorded Detroit fixture, so no home address is written in this file.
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

import { DRAW_FAILURE_REASONS, failedDrawCap, main } from '../scripts/accuracy.js';
import type { DrawFailureReason } from '../scripts/accuracy.js';
import { ROW_ID_PROPERTY, type FeedFailReason } from '../src/feed.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ROW_ID = 'planted-row-id-9f3a7c';
const RAW_VALUE = 'planted-raw-value-4d2b81';
const recorded: Record<string, unknown> = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/feed-candidates-2-woodward.json', import.meta.url)), 'utf8'),
).features[0].attributes;
const plantedAddress = String(recorded.PROPERTYADDRESS);
const plantedRow = { ...recorded, RAW_NOTE: RAW_VALUE, [ROW_ID_PROPERTY]: ROW_ID };
const planted = [plantedAddress.toLowerCase(), ROW_ID.toLowerCase(), RAW_VALUE.toLowerCase()];

const reasonArb = fc.constantFrom<DrawFailureReason>(...DRAW_FAILURE_REASONS);
const spaceFailureArb = fc.oneof(
  fc.constantFrom<FeedFailReason>('timeout', 'too-large', 'http-status', 'bad-shape').map((reason) => ({ kind: 'failed', reason })),
  fc.constantFrom('error', 'bad-count', 'bad-range').map((kind) => ({ kind })),
);

interface Printed {
  channel: 'out' | 'err';
  line: string;
}

async function runMain(count: number): Promise<Printed[]> {
  const printed: Printed[] = [];
  await main(
    ['detroit', String(count)],
    { out: (line) => printed.push({ channel: 'out', line }), err: (line) => printed.push({ channel: 'err', line }) },
    {},
  );
  return printed;
}

function drawsFailedLines(counts: Record<DrawFailureReason, number>): Printed[] {
  const total = DRAW_FAILURE_REASONS.reduce((sum, reason) => sum + counts[reason], 0);
  return [
    ...DRAW_FAILURE_REASONS.map((reason) => ({ channel: 'out' as const, line: `detroit draws failed ${reason} ${counts[reason]}` })),
    { channel: 'out' as const, line: `detroit draws failed ${total}` },
  ];
}

function expectNoPlantedValue(printed: readonly Printed[]): void {
  for (const { line } of printed) {
    const lower = line.toLowerCase();
    for (const value of planted) expect(lower).not.toContain(value);
  }
}

beforeEach(() => {
  for (const mock of Object.values(script)) mock.mockReset();
  script.geocode.mockResolvedValue({ ok: true, matches: [] });
  script.matchAddress.mockResolvedValue({ state: 'source-unavailable' });
  script.queryRowById.mockResolvedValue({ kind: 'row', row: plantedRow });
});

describe('Property 30: an unfinished city prints its Draws_Failed_Lines, then its error line, and nothing after', () => {
  /**
   * **Validates: Requirements 28.1, 28.2, 28.5, 28.6**
   */
  it('a city stopped by the cap prints one line per reason, the total, then the error line, and no planted value', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 20, max: 40 }),
        fc.integer({ min: 0, max: 5 }),
        fc.infiniteStream(reasonArb),
        async (count, readableBefore, reasons) => {
          const cap = failedDrawCap(count);
          const failures = [...reasons.take(cap + 1)];
          script.querySampleSpace.mockResolvedValue({ kind: 'space', size: count, first: 0 });
          script.queryRowAt.mockReset();
          for (let i = 0; i < readableBefore; i += 1) script.queryRowAt.mockResolvedValueOnce({ kind: 'row', row: plantedRow });
          for (const reason of failures) script.queryRowAt.mockResolvedValueOnce({ kind: 'failed', reason });
          script.queryRowAt.mockResolvedValue({ kind: 'unresolved' });

          const printed = await runMain(count);

          const counts = Object.fromEntries(DRAW_FAILURE_REASONS.map((r) => [r, failures.filter((f) => f === r).length])) as Record<
            DrawFailureReason,
            number
          >;
          expect(printed).toEqual([...drawsFailedLines(counts), { channel: 'err', line: 'error: too-many-failed-draws' }]);
          expect(printed[printed.length - 1]?.line).toBe('error: too-many-failed-draws');
          expect(printed.filter((p) => p.line.includes('error:'))).toHaveLength(1);
          expectNoPlantedValue(printed);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 28.1, 28.2, 28.3, 28.5, 28.6**
   */
  it('a city stopped by a failed space read prints draws failed: 0 and every reason at 0, then the error line', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 100 }), spaceFailureArb, async (count, outcome) => {
        script.querySampleSpace.mockResolvedValue(outcome);
        script.queryRowAt.mockReset();
        script.queryRowAt.mockResolvedValue({ kind: 'row', row: plantedRow });

        const printed = await runMain(count);

        const kind = outcome.kind === 'failed' ? (outcome as { reason: string }).reason : 'feed-error';
        const zero = Object.fromEntries(DRAW_FAILURE_REASONS.map((r) => [r, 0])) as Record<DrawFailureReason, number>;
        expect(printed).toEqual([...drawsFailedLines(zero), { channel: 'err', line: `error: ${kind}` }]);
        expect(printed[printed.length - 1]?.channel).toBe('err');
        expect(script.queryRowAt).not.toHaveBeenCalled();
        expectNoPlantedValue(printed);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
