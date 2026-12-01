// Does not cover the visitor pick's own choice rules, the near-miss forms, the report text, the verdict rule,
// the class comparison, the file writing, or any real network call: the Feed draw, the matcher and the
// Geocoder are scripted. runAccuracy itself, the row check and the classifier are the real code.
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
const rowFor = (i: number): FeedRow => ({ ...recordedRow, [ROW_ID_PROPERTY]: String(700 + i) });

const choiceText = recorded.matchedAddress;
const sameMatch: GeocoderMatch = { matchedAddress: choiceText, addressComponents: recorded.addressComponents, geo: null, point: null };

type First = 'matched' | 'confirm-address' | 'more-than-one-address' | 'address-not-found' | 'source-unavailable';
type Second = 'matched' | 'confirm-address' | 'more-than-one-address' | 'address-not-found';

interface Step {
  first: First;
  pickable: boolean;
  second: Second;
}

const step = fc.record({
  first: fc.constantFrom<First>(
    'matched',
    'confirm-address',
    'more-than-one-address',
    'address-not-found',
    'source-unavailable',
  ),
  pickable: fc.boolean(),
  second: fc.constantFrom<Second>('matched', 'confirm-address', 'more-than-one-address', 'address-not-found'),
});

// A matched result with no kept row is a wrong-record outcome, so no near-miss call follows it.
function resultFor(state: First | Second): unknown {
  if (state === 'matched') {
    const diagnostics = { candidateCount: 0, keptCount: 0, unconfirmedCount: 0, candidates: [] };
    return { state, matchedAddress: choiceText, kept: [], diagnostics };
  }
  if (state === 'confirm-address' || state === 'more-than-one-address') return { state, choices: [choiceText] };
  return { state };
}

function arrange(steps: Step[]): void {
  let current = steps[0] as Step;
  let calls = 0;
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: steps.length, first: 0 });
  script.queryRowById.mockResolvedValue({ kind: 'none' });
  script.queryRowAt.mockImplementation(async (_spec: unknown, index: number) => {
    current = steps[index] as Step;
    calls = 0;
    return { kind: 'row', row: rowFor(index) };
  });
  script.matchAddress.mockImplementation(async () => {
    calls += 1;
    return resultFor(calls === 1 ? current.first : current.second);
  });
  script.geocode.mockImplementation(async () => ({
    ok: true,
    matches: current.pickable ? [sameMatch] : [],
  }));
}

beforeEach(() => {
  for (const fn of Object.values(script)) fn.mockReset();
});

describe('the started-as counts', () => {
  it('counts each row by its first Matcher result, whatever the visitor pick and the final Outcome', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 8 }), async (steps) => {
        for (const fn of Object.values(script)) fn.mockReset();
        arrange(steps);

        const lines: string[] = [];
        const counts = await runAccuracy(spec, steps.length, { randomInt: () => 0 }, undefined, (l) => lines.push(l));

        expect(counts.drawn).toBe(steps.length);
        expect(lines).toHaveLength(counts.wrongRecord);
        expect(lines.every((l) => l.startsWith('wrong-record: '))).toBe(true);
        expect(counts.startedAsConfirmAddress).toBe(steps.filter((s) => s.first === 'confirm-address').length);
        expect(counts.startedAsMoreThanOneAddress).toBe(
          steps.filter((s) => s.first === 'more-than-one-address').length,
        );
        // A row that started with neither state is never counted by a later result.
        const neither = steps.filter((s) => s.first !== 'confirm-address' && s.first !== 'more-than-one-address');
        expect(counts.startedAsConfirmAddress + counts.startedAsMoreThanOneAddress).toBe(steps.length - neither.length);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('counts a row once under its first state even when the second result is the other state', async () => {
    const steps: Step[] = [
      { first: 'confirm-address', pickable: true, second: 'more-than-one-address' },
      { first: 'more-than-one-address', pickable: true, second: 'confirm-address' },
    ];
    arrange(steps);

    const counts = await runAccuracy(spec, 2, { randomInt: () => 0 });

    expect(counts.startedAsConfirmAddress).toBe(1);
    expect(counts.startedAsMoreThanOneAddress).toBe(1);
  });
});
