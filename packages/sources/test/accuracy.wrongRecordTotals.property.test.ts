// Does not cover the content of a wrong-record line beyond its route and drawn-verdict words, the other
// counts in the files, the Markdown file, the verdict rule, or any real network call: the Feed draw, the
// matcher and the Geocoder are scripted. runAccuracy and the JSON formatter are the real code.
// Rows come from the recorded Detroit fixture, so no home address is written in this file.
// Each run writes its file in its own new empty folder under one parent, deleted once at the end.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fc from 'fast-check';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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

import {
  DRAWN_VERDICTS,
  ROUTES,
  formatAccuracyJson,
  runAccuracy,
  type CityCounts,
  type DrawnVerdict,
  type Route,
} from '../scripts/accuracy.js';
import { ROW_ID_PROPERTY, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import type { GeocoderMatch } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { runFolders } from './helpers/runFolders.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const recorded: GeocoderMatch = fixture('geocode-2-woodward.json').result.addressMatches[0];
const recordedRow: Record<string, unknown> = fixture('feed-candidates-2-woodward.json').features[0].attributes;
const rowFor = (i: number): FeedRow => ({ ...recordedRow, [ROW_ID_PROPERTY]: String(700 + i) });
const otherRow: FeedRow = { ...recordedRow, [ROW_ID_PROPERTY]: '900003' };

const line = recorded.matchedAddress;
const sameMatch: GeocoderMatch = { matchedAddress: line, addressComponents: recorded.addressComponents, geo: null, point: null };

const CITY_KEYS = ['detroit', 'dallas'] as const;

interface Step {
  route: Route;
  verdict: DrawnVerdict;
}

const step = fc.record({
  route: fc.constantFrom<Route>(...ROUTES),
  verdict: fc.constantFrom<DrawnVerdict>(...DRAWN_VERDICTS),
});
const sequence = fc.array(step, { minLength: 1, maxLength: 8 });

function matched(current: Step, index: number): unknown {
  const candidates =
    current.verdict === 'not-a-candidate'
      ? [{ rowId: '900003', verdict: 'keep', addressText: '' }]
      : [
          { rowId: String(700 + index), verdict: current.verdict, addressText: '' },
          { rowId: '900003', verdict: 'keep', addressText: '' },
        ];
  const diagnostics = { candidateCount: candidates.length, keptCount: 1, unconfirmedCount: 0, candidates };
  return { state: 'matched', matchedAddress: line, kept: [otherRow], diagnostics };
}

function arrange(steps: Step[]): void {
  let current = steps[0] as Step;
  let index = 0;
  let calls = 0;
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: steps.length, first: 0 });
  script.queryRowById.mockResolvedValue({ kind: 'none' });
  script.queryRowAt.mockImplementation(async (_spec: unknown, at: number) => {
    index = at;
    current = steps[at] as Step;
    calls = 0;
    return { kind: 'row', row: rowFor(at) };
  });
  script.matchAddress.mockImplementation(async () => {
    calls += 1;
    if (current.route === 'direct') return matched(current, index);
    if (calls === 1) {
      return { state: current.route === 'confirmed' ? 'confirm-address' : 'more-than-one-address', choices: [line] };
    }
    return matched(current, index);
  });
  script.geocode.mockImplementation(async () => ({ ok: true, matches: [sameMatch] }));
}

const word = (text: string, name: string): string => new RegExp(`(?:^| )${name}=(\\S+)`).exec(text)?.[1] ?? '';

function tally(lines: readonly string[]): { byRoute: Record<string, number>; byVerdict: Record<string, number> } {
  const byRoute = Object.fromEntries(ROUTES.map((r) => [r, 0]));
  const byVerdict = Object.fromEntries(DRAWN_VERDICTS.map((v) => [v, 0]));
  for (const text of lines) {
    byRoute[word(text, 'route')] = (byRoute[word(text, 'route')] ?? 0) + 1;
    byVerdict[word(text, 'drawn-verdict')] = (byVerdict[word(text, 'drawn-verdict')] ?? 0) + 1;
  }
  return { byRoute, byVerdict };
}

const sum = (values: Record<string, number>): number => Object.values(values).reduce((a, b) => a + b, 0);

beforeEach(() => {
  for (const fn of Object.values(script)) fn.mockReset();
});

const folders = runFolders('aavi-totals-');

describe('the wrong-record totals in the published file', () => {
  beforeAll(async () => {
    await folders.open();
  });
  afterAll(async () => {
    await folders.close();
  });

  it('**Validates: Requirements 25.14** equal the sum of the printed lines, for each city and for the total', async () => {
    await fc.assert(
      fc.asyncProperty(fc.tuple(sequence, sequence), async (sequences) => {
        const dir = folders.next();
        const cities: CityCounts[] = [];
        const printed: string[][] = [];
        for (const [i, key] of CITY_KEYS.entries()) {
          for (const fn of Object.values(script)) fn.mockReset();
          const steps = sequences[i] as Step[];
          arrange(steps);
          const lines: string[] = [];
          const spec = { ...detroitSpec, key };
          cities.push(await runAccuracy(spec, steps.length, { randomInt: () => 0 }, undefined, (l) => lines.push(l)));
          printed.push(lines);
        }

        const file = join(dir, 'accuracy.json');
        writeFileSync(file, formatAccuracyJson(cities, '2000-01-01T00:00:00.000Z', 5, '9.8.7-test'), 'utf8');
        const json = JSON.parse(readFileSync(file, 'utf8')) as {
          cities: CityCounts[];
          total: CityCounts;
        };

        const all: string[] = [];
        CITY_KEYS.forEach((key, i) => {
          const lines = printed[i] as string[];
          all.push(...lines);
          const written = json.cities[i] as CityCounts;
          const { byRoute, byVerdict } = tally(lines);
          expect(written.key).toBe(key);
          expect(lines).toHaveLength((sequences[i] as Step[]).length);
          expect(written.wrongRecord).toBe(lines.length);
          expect(written.wrongRecordByRoute).toEqual(byRoute);
          expect(written.wrongRecordByDrawnVerdict).toEqual(byVerdict);
          expect(sum(written.wrongRecordByRoute)).toBe(lines.length);
          expect(sum(written.wrongRecordByDrawnVerdict)).toBe(lines.length);
        });

        const { byRoute, byVerdict } = tally(all);
        expect(json.total.wrongRecord).toBe(all.length);
        expect(json.total.wrongRecordByRoute).toEqual(byRoute);
        expect(json.total.wrongRecordByDrawnVerdict).toEqual(byVerdict);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 300_000);
});
