// Does not cover the wrong-record line, the near-miss forms, the verdict rules alone or any real network
// call. The Feed draw, the matcher and the Geocoder are scripted. runAccuracy, main and the report
// formatters are the real code, and the files go to a temporary folder, never the repo's docs folder.
// Rows come from the recorded Detroit fixture, so no home address is written in this file.
import fc from 'fast-check';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

import { DRAW_FAILURE_REASONS, failedDrawCap, main, runAccuracy } from '../scripts/accuracy.js';
import type { DrawFailureReason } from '../scripts/accuracy.js';
import { ROW_ID_PROPERTY, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import { specs } from '../src/specs.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const recordedRow: Record<string, unknown> = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/feed-candidates-2-woodward.json', import.meta.url)), 'utf8'),
).features[0].attributes;
const readableRow: FeedRow = { ...recordedRow, [ROW_ID_PROPERTY]: '719' };

const LEGEND = "A draw the city's server did not return in time is skipped and counted; it says nothing about matching.";
const temps: string[] = [];

beforeEach(() => {
  for (const mock of Object.values(script)) mock.mockReset();
  script.geocode.mockResolvedValue({ ok: true, matches: [] });
  script.matchAddress.mockResolvedValue({ state: 'address-not-found' });
  script.queryRowById.mockResolvedValue({ kind: 'row', row: readableRow });
});

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const spaceOf = (size: number) => script.querySampleSpace.mockResolvedValue({ kind: 'space', size, first: 0 });
const failed = (reason: DrawFailureReason) => ({ kind: 'failed', reason });
const unresolved = { kind: 'unresolved' };
const go = (count: number) => runAccuracy(spec, count, { randomInt: () => 0 });

describe('counting a Draw_Failure', () => {
  it.each(DRAW_FAILURE_REASONS.filter((r) => r !== 'feed-error'))('counts one %s under its own reason', async (reason) => {
    spaceOf(3);
    script.queryRowAt.mockResolvedValueOnce(failed(reason)).mockResolvedValue(unresolved);
    const counts = await go(3);
    expect(counts.drawFailures[reason]).toBe(1);
    expect(counts.drawFailuresTotal).toBe(1);
    for (const other of DRAW_FAILURE_REASONS.filter((r) => r !== reason)) expect(counts.drawFailures[other]).toBe(0);
  });

  it('counts a draw error under feed-error', async () => {
    spaceOf(3);
    script.queryRowAt.mockResolvedValueOnce({ kind: 'error' }).mockResolvedValue(unresolved);
    const counts = await go(3);
    expect(counts.drawFailures['feed-error']).toBe(1);
    expect(counts.drawFailuresTotal).toBe(1);
  });

  it('keeps a failure out of drawn, unresolved, the outcomes and the median time', async () => {
    spaceOf(2);
    script.queryRowAt.mockResolvedValueOnce(failed('timeout')).mockResolvedValueOnce(unresolved);
    const counts = await go(2);
    expect(counts).toMatchObject({ drawn: 1, unresolved: 1, answered: 0, sameRecord: 0, wrongRecord: 0, medianMs: 0 });
    expect(counts.visitorCouldNotPick).toBe(0);
  });

  it('adds the per-reason counts up to the total', async () => {
    spaceOf(10);
    script.queryRowAt
      .mockResolvedValueOnce(failed('timeout'))
      .mockResolvedValueOnce(failed('bad-shape'))
      .mockResolvedValueOnce({ kind: 'error' })
      .mockResolvedValue(unresolved);
    const counts = await go(10);
    expect(counts.drawFailures).toEqual({ timeout: 1, 'transport-limit': 0, 'feed-error': 1, 'bad-shape': 1 });
    expect(counts.drawFailuresTotal).toBe(3);
  });
});

describe('the Failed_Draw_Cap', () => {
  it.each([
    [1, 3],
    [10, 3],
    [30, 3],
    [31, 4],
    [100, 10],
  ])('%i draws give a cap of %i', (count, cap) => {
    expect(failedDrawCap(count)).toBe(cap);
  });

  it('finishes the city, with a verdict, when the failures sit exactly at the cap', async () => {
    spaceOf(10);
    script.queryRowAt
      .mockResolvedValueOnce(failed('timeout'))
      .mockResolvedValueOnce(failed('timeout'))
      .mockResolvedValueOnce(failed('timeout'))
      .mockResolvedValue(unresolved);
    const counts = await go(10);
    expect(counts.drawFailuresTotal).toBe(3);
    expect(counts.verdict).toBe('pass');
    expect(script.queryRowAt).toHaveBeenCalledTimes(10);
  });

  it('stops drawing with too-many-failed-draws one failure above the cap', async () => {
    spaceOf(10);
    script.queryRowAt.mockResolvedValue(failed('timeout'));
    await expect(go(10)).rejects.toMatchObject({ kind: 'too-many-failed-draws' });
    expect(script.queryRowAt).toHaveBeenCalledTimes(4);
  });

  it('prints error: too-many-failed-draws, counts the city as not finished and writes nothing', async () => {
    spaceOf(5);
    script.queryRowAt.mockResolvedValue(failed('timeout'));
    const docs = join(mkdtempSync(join(tmpdir(), 'aavi-draw-')), 'docs');
    temps.push(join(docs, '..'));
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(['detroit', '5'], { out: (l) => out.push(l), err: (l) => err.push(l) }, {}, docs);
    expect(code).toBe(1);
    expect(err).toEqual(['error: too-many-failed-draws']);
    expect(out).toEqual([
      'detroit draws failed timeout 4',
      'detroit draws failed transport-limit 0',
      'detroit draws failed feed-error 0',
      'detroit draws failed bad-shape 0',
      'detroit draws failed 4',
    ]);

    const all = await main(['--all', '5', '--write'], { out: (l) => out.push(l), err: (l) => err.push(l) }, {}, docs);
    expect(all).toBe(1);
    expect(err.filter((l) => l.endsWith(' error: too-many-failed-draws'))).toHaveLength(specs.size);
    expect(out[out.length - 1]).toBe('total accuracy: fail');
    expect(() => readFileSync(join(docs, 'accuracy.md'))).toThrow();
    expect(() => readFileSync(join(docs, 'accuracy.json'))).toThrow();
  });
});

describe('a failed space read', () => {
  it.each(['timeout', 'transport-limit', 'bad-shape'] as const)('ends the city at once with error: %s and draws no row', async (reason) => {
    script.querySampleSpace.mockResolvedValue(failed(reason));
    await expect(go(5)).rejects.toMatchObject({ kind: reason });
    expect(script.queryRowAt).not.toHaveBeenCalled();
    expect(script.matchAddress).not.toHaveBeenCalled();
  });
});

describe('a failed lookup', () => {
  it('is a Non_Answer state and never a Draw_Failure', async () => {
    spaceOf(1);
    script.queryRowAt.mockResolvedValue({ kind: 'row', row: readableRow });
    script.matchAddress.mockResolvedValue({ state: 'source-unavailable' });
    const counts = await go(1);
    expect(counts.nonAnswerCounts['source-unavailable']).toBe(1);
    expect(counts.drawFailuresTotal).toBe(0);
    expect(Object.values(counts.drawFailures).every((n) => n === 0)).toBe(true);
    expect(counts).toMatchObject({ drawn: 1, answered: 0, verdict: 'pass' });
  });
});

describe('drawn plus the failures', () => {
  const step = fc.constantFrom<'ok' | DrawFailureReason | 'error'>('ok', 'ok', ...DRAW_FAILURE_REASONS, 'error');

  it('equals the requested count, and the cap decides whether the city finishes', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 40 }), async (steps) => {
        script.queryRowAt.mockReset();
        spaceOf(steps.length);
        for (const s of steps) {
          script.queryRowAt.mockResolvedValueOnce(s === 'ok' ? unresolved : s === 'error' ? { kind: 'error' } : failed(s));
        }
        const failures = steps.filter((s) => s !== 'ok').length;
        if (failures > failedDrawCap(steps.length)) {
          await expect(go(steps.length)).rejects.toMatchObject({ kind: 'too-many-failed-draws' });
          return;
        }
        const counts = await go(steps.length);
        expect(counts.drawFailuresTotal).toBe(failures);
        expect(Object.values(counts.drawFailures).reduce((a, b) => a + b, 0)).toBe(failures);
        expect(counts.drawn + counts.drawFailuresTotal).toBe(steps.length);
        expect(counts.verdict).toBe('pass');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('the Accuracy_Files', () => {
  it('hold the draws failed counts for each city and the total, and the legend line', async () => {
    script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 5, first: 0 });
    let call = 0;
    script.queryRowAt.mockImplementation(async () => {
      const n = call % 5;
      call += 1;
      if (n === 0) return failed('timeout');
      if (n === 1) return failed('bad-shape');
      return unresolved;
    });
    const docs = join(mkdtempSync(join(tmpdir(), 'aavi-draw-')), 'docs');
    temps.push(join(docs, '..'));
    const out: string[] = [];
    const code = await main(['--all', '5', '--write'], { out: (l) => out.push(l), err: () => {} }, {}, docs);
    expect(code).toBe(0);

    const json = JSON.parse(readFileSync(join(docs, 'accuracy.json'), 'utf8'));
    expect(json.cities).toHaveLength(specs.size);
    for (const city of json.cities) {
      expect(city.drawFailures).toEqual({ timeout: 1, 'transport-limit': 0, 'feed-error': 0, 'bad-shape': 1 });
      expect(city.drawFailuresTotal).toBe(2);
      expect(city.drawn).toBe(3);
    }
    expect(json.total.drawFailuresTotal).toBe(2 * specs.size);
    expect(json.total.drawFailures.timeout).toBe(specs.size);
    expect(json.total.drawFailures['bad-shape']).toBe(specs.size);

    const md = readFileSync(join(docs, 'accuracy.md'), 'utf8');
    const head = md.split('\n').find((l) => l.startsWith('| City') || l.includes('Draws failed')) ?? '';
    const cells = head.split('|').map((c) => c.trim());
    const at = cells.indexOf('Draws failed');
    expect(at).toBeGreaterThan(0);
    const body = md.split('\n').filter((l) => l.startsWith('| ') && !l.includes('---') && l !== head);
    expect(body).toHaveLength(specs.size + 1);
    for (const line of body.slice(0, -1)) expect(line.split('|').map((c) => c.trim())[at]).toBe('2');
    expect(body[body.length - 1]?.split('|').map((c) => c.trim())[at]).toBe(String(2 * specs.size));
    expect(md).toContain(LEGEND);
  });

  it('also print draws failed lines for each reason and the total, and 0 when none failed', async () => {
    spaceOf(3);
    script.queryRowAt.mockResolvedValueOnce(failed('timeout')).mockResolvedValue(unresolved);
    const out: string[] = [];
    await main(['detroit', '3'], { out: (l) => out.push(l), err: () => {} }, {});
    expect(out.some((l) => /draws failed timeout 1$/.test(l))).toBe(true);
    expect(out.some((l) => /draws failed 1$/.test(l))).toBe(true);

    script.queryRowAt.mockReset();
    script.queryRowAt.mockResolvedValue(unresolved);
    out.length = 0;
    await main(['detroit', '3'], { out: (l) => out.push(l), err: () => {} }, {});
    expect(out.some((l) => /draws failed 0$/.test(l))).toBe(true);
  });
});
