// Does not cover the near-miss forms, the report text, the verdict rule, the class comparison, the file
// writing, or any real network call: the Feed draw, the matcher and the Geocoder are scripted.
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

const OWN_ZIP = String(recorded.addressComponents.zip);
const elsewhere = recorded.matchedAddress.replace('WOODWARD', 'ELSEWHERE');

// Each Choice gets its own ZIP, so the scripted Geocoder can tell the row's address in that ZIP from the rest.
const zipOf = (i: number) => String(10000 + i);
const choiceText = (i: number) => recorded.matchedAddress.replace(OWN_ZIP, zipOf(i));

type LocalityMode = 'one' | 'none' | 'two' | 'failed';
type RowMode = 'same' | 'other' | 'none' | 'two';

const matchOf = (matchedAddress: string, zip: string): GeocoderMatch => ({
  matchedAddress,
  addressComponents: { ...recorded.addressComponents, zip },
  geo: null,
  point: null,
});

function localityReply(i: number, mode: LocalityMode): unknown {
  const one = matchOf(choiceText(i), zipOf(i));
  if (mode === 'one') return { ok: true, matches: [one] };
  if (mode === 'none') return { ok: true, matches: [] };
  if (mode === 'two') return { ok: true, matches: [one, matchOf(elsewhere, zipOf(i))] };
  return { ok: false, reason: 'timeout' };
}

function rowReply(i: number, mode: RowMode): unknown {
  if (mode === 'same') return { ok: true, matches: [matchOf(choiceText(i), zipOf(i))] };
  if (mode === 'other') return { ok: true, matches: [matchOf(elsewhere, zipOf(i))] };
  if (mode === 'none') return { ok: true, matches: [] };
  return { ok: true, matches: [matchOf(choiceText(i), zipOf(i)), matchOf(elsewhere, zipOf(i))] };
}

const plan = fc.array(
  fc.record({
    locality: fc.constantFrom<LocalityMode>('one', 'none', 'two', 'failed'),
    rowMode: fc.constantFrom<RowMode>('same', 'other', 'none', 'two'),
  }),
  { minLength: 2, maxLength: 10 },
);

const chosen = (p: { locality: LocalityMode; rowMode: RowMode }) => p.locality === 'one' && p.rowMode === 'same';

function arrange(choices: { locality: LocalityMode; rowMode: RowMode }[], second: 'matched' | 'choices') {
  const texts = choices.map((_, i) => choiceText(i));
  script.geocode.mockImplementation(async (query: string) => {
    const at = texts.indexOf(query);
    if (at >= 0) return localityReply(at, choices[at].locality);
    const zip = query.slice(query.lastIndexOf(' ') + 1);
    const i = Number(zip) - 10000;
    return rowReply(i, choices[i].rowMode);
  });
  const nonAnswer = { state: 'address-not-found' };
  script.matchAddress.mockResolvedValue(nonAnswer);
  script.matchAddress.mockResolvedValueOnce({ state: 'more-than-one-address', choices: texts });
  script.matchAddress.mockResolvedValueOnce(
    second === 'matched'
      ? { state: 'matched', matchedAddress: recorded.matchedAddress, kept: [row] }
      : { state: 'more-than-one-address', choices: texts },
  );
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 1, first: 0 });
  script.queryRowAt.mockResolvedValue({ kind: 'row', row });
  return texts;
}

beforeEach(() => {
  for (const fn of Object.values(script)) fn.mockReset();
});

describe('the visitor pick', () => {
  it('keeps a Choice only when the row and locality geocode back to it, whatever its position', async () => {
    await fc.assert(
      fc.asyncProperty(plan, fc.constantFrom<'matched' | 'choices'>('matched', 'choices'), async (choices, second) => {
        for (const fn of Object.values(script)) fn.mockReset();
        const texts = arrange(choices, second);
        const keptAt = choices.map((c, i) => (chosen(c) ? i : -1)).filter((i) => i >= 0);

        const counts = await runAccuracy(spec, 1, { randomInt: () => 0 });

        // Bound: one locality call per Choice, one row call per Choice whose locality read.
        const resolved = choices.filter((c) => c.locality === 'one').length;
        expect(script.geocode).toHaveBeenCalledTimes(choices.length + resolved);

        if (keptAt.length !== 1) {
          expect(counts).toMatchObject({ visitorCouldNotPick: 1, answered: 0, sameRecord: 0, verdict: 'pass' });
          expect(script.matchAddress).toHaveBeenCalledTimes(1);
          return;
        }
        expect(counts.visitorCouldNotPick).toBe(0);
        expect(script.matchAddress.mock.calls[1]?.[1]).toBe(texts[keptAt[0]]);
        if (second === 'matched') {
          // Near-miss forms follow a matched row, so more than two matcher calls is expected here.
          expect(counts).toMatchObject({ answered: 1, sameRecord: 1 });
        } else {
          expect(script.matchAddress).toHaveBeenCalledTimes(2);
          expect(counts.nonAnswerCounts['more-than-one-address']).toBe(1);
          expect(counts.answered).toBe(0);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('confirms the one line of a Confirm_Result only when the row and locality geocode back to it', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<LocalityMode>('one', 'none', 'two', 'failed'),
        fc.constantFrom<RowMode>('same', 'other', 'none', 'two'),
        fc.constantFrom<'matched' | 'confirm'>('matched', 'confirm'),
        async (locality, rowMode, second) => {
          for (const fn of Object.values(script)) fn.mockReset();
          const only = [{ locality, rowMode }];
          const texts = arrange(only, 'matched');
          script.matchAddress.mockReset();
          script.matchAddress.mockResolvedValue({ state: 'address-not-found' });
          script.matchAddress.mockResolvedValueOnce({ state: 'confirm-address', choices: texts });
          script.matchAddress.mockResolvedValueOnce(
            second === 'matched'
              ? { state: 'matched', matchedAddress: recorded.matchedAddress, kept: [row] }
              : { state: 'confirm-address', choices: texts },
          );

          const counts = await runAccuracy(spec, 1, { randomInt: () => 0 });

          expect(counts.startedAsConfirmAddress).toBe(1);
          expect(counts.choicesZipOrTownOnly + counts.choicesStreetDiffer).toBe(0);
          if (!chosen(only[0])) {
            expect(counts).toMatchObject({ visitorCouldNotPick: 1, answered: 0, verdict: 'pass' });
            expect(script.matchAddress).toHaveBeenCalledTimes(1);
          } else if (second === 'matched') {
            expect(counts).toMatchObject({ visitorCouldNotPick: 0, answered: 1, sameRecord: 1 });
            expect(script.matchAddress.mock.calls[1]?.[1]).toBe(texts[0]);
          } else {
            expect(counts.nonAnswerCounts['confirm-address']).toBe(1);
            expect(script.matchAddress).toHaveBeenCalledTimes(2);
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
  it('is not moved by the order of the Choices', async () => {
    await fc.assert(
      fc.asyncProperty(plan, fc.nat(), async (choices, turn) => {
        const keptTexts = (list: typeof choices) => {
          for (const fn of Object.values(script)) fn.mockReset();
          arrange(list, 'matched');
          return runAccuracy(spec, 1, { randomInt: () => 0 }).then((c) => c.visitorCouldNotPick);
        };
        const by = turn % choices.length;
        const rotated = [...choices.slice(by), ...choices.slice(0, by)];
        // The count of kept Choices, and so the could-not-pick result, depends on the set and not the order.
        expect(await keptTexts(rotated)).toBe(await keptTexts(choices));
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
