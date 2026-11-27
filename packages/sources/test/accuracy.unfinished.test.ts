// Does not cover the lines of a finished city, the Accuracy_File contents, the draw read itself or any real
// network call. The Feed draw, the matcher and the Geocoder are scripted. main and runAccuracy are the real
// code, and any file goes to a temporary folder. Rows come from the recorded Detroit fixture, so no home
// address is written in this file.
import fc from 'fast-check';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

import { DRAW_FAILURE_REASONS, main } from '../scripts/accuracy.js';
import type { DrawFailureReason } from '../scripts/accuracy.js';
import { ROW_ID_PROPERTY, type FeedRow } from '../src/feed.js';
import { specs } from '../src/specs.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const recordedRow: Record<string, unknown> = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/feed-candidates-2-woodward.json', import.meta.url)), 'utf8'),
).features[0].attributes;
const ROW_ID = '719';
const readableRow: FeedRow = { ...recordedRow, [ROW_ID_PROPERTY]: ROW_ID };

const temps: string[] = [];
const failed = (reason: DrawFailureReason) => ({ kind: 'failed', reason });
const unresolved = { kind: 'unresolved' };
const space = (size: number) => ({ kind: 'space', size, first: 0 });

beforeEach(() => {
  for (const mock of Object.values(script)) mock.mockReset();
  script.geocode.mockResolvedValue({ ok: true, matches: [] });
  script.matchAddress.mockResolvedValue({ state: 'address-not-found' });
  script.queryRowById.mockResolvedValue({ kind: 'row', row: readableRow });
});

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// One timeline for both streams, so the order of lines across out and err is what the test sees.
async function run(argv: string[], docsDir?: string) {
  const lines: string[] = [];
  const code = await main(argv, { out: (l) => lines.push(l), err: (l) => lines.push(l) }, {}, docsDir);
  return { code, lines };
}

const noFailures: Record<DrawFailureReason, number> = { timeout: 0, 'transport-limit': 0, 'feed-error': 0, 'bad-shape': 0 };

function drawsFailedLines(key: string, counts: Record<DrawFailureReason, number>): string[] {
  const total = DRAW_FAILURE_REASONS.reduce((n, r) => n + counts[r], 0);
  return [...DRAW_FAILURE_REASONS.map((r) => `${key} draws failed ${r} ${counts[r]}`), `${key} draws failed ${total}`];
}

describe('a city stopped by the failed-draw cap', () => {
  it('prints the draws-failed lines and then the error line, with nothing after it', async () => {
    script.querySampleSpace.mockResolvedValue(space(5));
    script.queryRowAt.mockResolvedValue(failed('timeout'));
    const { code, lines } = await run(['detroit', '5']);
    expect(code).toBe(1);
    expect(lines).toEqual([...drawsFailedLines('detroit', { ...noFailures, timeout: 4 }), 'error: too-many-failed-draws']);
  });

  it('counts each reason on its own line in the words a finished city uses', async () => {
    script.querySampleSpace.mockResolvedValue(space(5));
    script.queryRowAt
      .mockResolvedValueOnce(failed('timeout'))
      .mockResolvedValueOnce(failed('bad-shape'))
      .mockResolvedValueOnce({ kind: 'error' })
      .mockResolvedValueOnce(failed('transport-limit'))
      .mockResolvedValue(failed('timeout'));
    const { lines } = await run(['detroit', '5']);
    expect(lines).toEqual([
      ...drawsFailedLines('detroit', { timeout: 1, 'transport-limit': 1, 'feed-error': 1, 'bad-shape': 1 }),
      'error: too-many-failed-draws',
    ]);
  });
});

describe('a city stopped by a failed Space_Call', () => {
  it.each(['timeout', 'transport-limit', 'bad-shape'] as const)(
    'prints draws failed 0 and then error: %s',
    async (reason) => {
      script.querySampleSpace.mockResolvedValue(failed(reason));
      const { code, lines } = await run(['detroit', '5']);
      expect(code).toBe(1);
      expect(lines).toEqual([...drawsFailedLines('detroit', noFailures), `error: ${reason}`]);
      expect(lines).toContain('detroit draws failed 0');
      expect(script.queryRowAt).not.toHaveBeenCalled();
    },
  );
});

describe('what an unfinished city prints', () => {
  it('holds only fixed words and counts, never an address, Row_Id or raw value', async () => {
    script.querySampleSpace.mockResolvedValue(space(10));
    script.queryRowAt.mockResolvedValueOnce({ kind: 'row', row: readableRow }).mockResolvedValue(failed('timeout'));
    const { lines } = await run(['detroit', '10']);
    const shape = /^(detroit draws failed( (timeout|transport-limit|feed-error|bad-shape))? \d+|error: [a-z-]+)$/;
    const raw = Object.values(recordedRow)
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 3)
      .map((v) => v.trim());
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).toMatch(shape);
      expect(line).not.toContain(ROW_ID_PROPERTY);
      for (const value of raw) expect(line).not.toContain(value);
    }
  });

  it('keeps the same fixed shape for any mix of failures', async () => {
    const step = fc.constantFrom<DrawFailureReason | 'error'>(...DRAW_FAILURE_REASONS, 'error');
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 4, maxLength: 12 }), async (steps) => {
        script.queryRowAt.mockReset();
        script.querySampleSpace.mockResolvedValue(space(10));
        for (const s of steps) script.queryRowAt.mockResolvedValueOnce(s === 'error' ? { kind: 'error' } : failed(s));
        script.queryRowAt.mockResolvedValue(failed('timeout'));
        const { lines } = await run(['detroit', '10']);
        expect(lines[lines.length - 1]).toBe('error: too-many-failed-draws');
        expect(lines).toHaveLength(DRAW_FAILURE_REASONS.length + 2);
        for (const line of lines.slice(0, -1)) expect(line).toMatch(/^detroit draws failed( [a-z-]+)? \d+$/);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('an --all run with one unfinished city', () => {
  const keys = [...specs.keys()];
  const stopped = keys[0] as string;

  it('still runs every other city, ends with total accuracy: fail and writes no file', async () => {
    script.querySampleSpace.mockImplementation(async (spec: { key: string }) =>
      spec.key === stopped ? failed('timeout') : space(3),
    );
    script.queryRowAt.mockResolvedValue(unresolved);
    const docs = join(mkdtempSync(join(tmpdir(), 'aavi-unfinished-')), 'docs');
    temps.push(join(docs, '..'));
    const { code, lines } = await run(['--all', '3', '--write'], docs);

    expect(code).toBe(1);
    expect(lines[lines.length - 1]).toBe('total accuracy: fail');
    const errorAt = lines.indexOf(`${stopped} error: timeout`);
    expect(errorAt).toBeGreaterThan(-1);
    expect(lines.slice(errorAt - 5, errorAt)).toEqual(drawsFailedLines(stopped, noFailures));
    expect(lines.slice(errorAt + 1).some((l) => l.startsWith(`${stopped} `))).toBe(false);
    for (const other of keys.slice(1)) {
      expect(lines.some((l) => l.startsWith(`${other} `) && l.includes('accuracy:'))).toBe(true);
    }
    expect(script.querySampleSpace).toHaveBeenCalledTimes(keys.length);
    expect(existsSync(join(docs, 'accuracy.md'))).toBe(false);
    expect(existsSync(join(docs, 'accuracy.json'))).toBe(false);
  });
});
