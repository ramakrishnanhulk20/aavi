// Does not cover a Choices_Result with several Choices, the near-miss forms, the report text, the verdict
// rule, or any real network call: the Feed draw, the matcher and the Geocoder are scripted.
// The row check, the classifier and runAccuracy itself are the real code.
// Rows come from the recorded Detroit fixture, so no home address is written in this file.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const script = vi.hoisted(() => ({
  matchAddress: vi.fn(),
  geocode: vi.fn(),
  querySampleSpace: vi.fn(),
  queryRowAt: vi.fn(),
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
}));

import { runAccuracy } from '../scripts/accuracy.js';
import { ROW_ID_PROPERTY, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import type { GeocoderMatch } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const spec = detroitSpec;
const recorded: GeocoderMatch = fixture('geocode-2-woodward.json').result.addressMatches[0];
const recordedRow: Record<string, unknown> = fixture('feed-candidates-2-woodward.json').features[0].attributes;
const row: FeedRow = { ...recordedRow, [ROW_ID_PROPERTY]: '719' };
const otherRow: FeedRow = { ...recordedRow, [ROW_ID_PROPERTY]: '900003' };

const line = recorded.matchedAddress;
const elsewhere = line.replace(/^\d+/, (digits) => String(Number(digits) + 2));

type LocalityMode = 'one' | 'none' | 'two' | 'failed';
type RowMode = 'same' | 'other' | 'none' | 'two';
type SecondMode = 'same-record' | 'wrong-record' | 'confirm' | 'choices' | 'refused';

const matchOf = (text: string): GeocoderMatch => ({ matchedAddress: text, addressComponents: recorded.addressComponents, geo: null, point: null });

function localityReply(mode: LocalityMode): unknown {
  if (mode === 'one') return { ok: true, matches: [matchOf(line)] };
  if (mode === 'none') return { ok: true, matches: [] };
  if (mode === 'two') return { ok: true, matches: [matchOf(line), matchOf(elsewhere)] };
  return { ok: false, reason: 'timeout' };
}

function rowReply(mode: RowMode): unknown {
  if (mode === 'same') return { ok: true, matches: [matchOf(line)] };
  if (mode === 'other') return { ok: true, matches: [matchOf(elsewhere)] };
  if (mode === 'none') return { ok: true, matches: [] };
  return { ok: true, matches: [matchOf(line), matchOf(elsewhere)] };
}

function diagnosticsOf(kept: FeedRow): unknown {
  const rowId = String(kept[ROW_ID_PROPERTY]);
  return {
    candidateCount: 1,
    keptCount: 1,
    unconfirmedCount: 0,
    candidates: [{ rowId, verdict: 'keep', addressText: '' }],
  };
}

function secondResult(mode: SecondMode): unknown {
  if (mode === 'same-record') return { state: 'matched', matchedAddress: line, kept: [row], diagnostics: diagnosticsOf(row) };
  if (mode === 'wrong-record') return { state: 'matched', matchedAddress: line, kept: [otherRow], diagnostics: diagnosticsOf(otherRow) };
  if (mode === 'confirm') return { state: 'confirm-address', choices: [line] };
  if (mode === 'choices') return { state: 'more-than-one-address', choices: [line, elsewhere] };
  return { state: 'address-not-found' };
}

beforeEach(() => {
  for (const fn of Object.values(script)) fn.mockReset();
});

describe('the visitor pick on a Confirm_Result', () => {
  it('confirms the one choice only when the row passes, and never confirms or picks twice', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<LocalityMode>('one', 'none', 'two', 'failed'),
        fc.constantFrom<RowMode>('same', 'other', 'none', 'two'),
        fc.constantFrom<SecondMode>('same-record', 'wrong-record', 'confirm', 'choices', 'refused'),
        async (locality, rowMode, second) => {
          for (const fn of Object.values(script)) fn.mockReset();
          script.geocode.mockImplementation(async (query: string) =>
            query === line ? localityReply(locality) : rowReply(rowMode),
          );
          script.matchAddress.mockResolvedValue({ state: 'address-not-found' });
          script.matchAddress.mockResolvedValueOnce({ state: 'confirm-address', choices: [line] });
          script.matchAddress.mockResolvedValueOnce(secondResult(second));
          script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 1, first: 0 });
          script.queryRowAt.mockResolvedValue({ kind: 'row', row });

          const counts = await runAccuracy(spec, 1, { randomInt: () => 0 });

          expect(counts.startedAsConfirmAddress).toBe(1);
          if (locality !== 'one' || rowMode !== 'same') {
            expect(counts).toMatchObject({ visitorCouldNotPick: 1, answered: 0, sameRecord: 0, wrongRecord: 0 });
            expect(script.matchAddress).toHaveBeenCalledTimes(1);
            return;
          }

          expect(counts.visitorCouldNotPick).toBe(0);
          expect(script.matchAddress.mock.calls[1]?.[1]).toBe(line);
          if (second === 'same-record') expect(counts).toMatchObject({ sameRecord: 1, answered: 1 });
          else if (second === 'wrong-record') expect(counts).toMatchObject({ wrongRecord: 1, answered: 1 });
          else {
            const state = second === 'confirm' ? 'confirm-address' : second === 'choices' ? 'more-than-one-address' : 'address-not-found';
            expect(counts.nonAnswerCounts[state]).toBe(1);
            expect(counts.answered).toBe(0);
            expect(script.matchAddress).toHaveBeenCalledTimes(2);
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
