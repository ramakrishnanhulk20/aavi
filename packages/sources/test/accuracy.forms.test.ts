// Does not cover the verdict rule, the report text, the draw of many rows, the visitor's pick, the file
// writing, or any real network call: the Feed draw and the matcher are scripted. The forms and the shape
// rule are the real code. Every address is joined from parts at run time, so no home address is written here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const script = vi.hoisted(() => ({
  matchAddress: vi.fn(),
  querySampleSpace: vi.fn(),
  queryRowAt: vi.fn(),
}));

vi.mock('../src/lookup.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lookup.js')>()),
  matchAddress: script.matchAddress,
}));
vi.mock('../src/feed.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/feed.js')>()),
  querySampleSpace: script.querySampleSpace,
  queryRowAt: script.queryRowAt,
}));

import { ADDRESS_SHAPES, buildNearMissForms, classifyShape, runAccuracy, type AddressShape } from '../scripts/accuracy.js';
import { ROW_ID_PROPERTY, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import type { GeocoderMatch } from '../src/types.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const recorded: GeocoderMatch = fixture('geocode-2-woodward.json').result.addressMatches[0];
const recordedRow: Record<string, unknown> = fixture('feed-candidates-2-woodward.json').features[0].attributes;

const addr = (...parts: string[]): string => parts.join(' ');

describe('the near-miss forms', () => {
  it('gives the five forms, in order, for a plain street with a suffix and no directional', () => {
    expect(buildNearMissForms(addr('14', 'Oak', 'St'))).toEqual([
      addr('16', 'Oak', 'St'),
      addr('14A', 'Oak', 'St'),
      addr('14', '1/2', 'Oak', 'St'),
      addr('14', 'N', 'Oak', 'St'),
      addr('14', 'Oak', 'AVE'),
    ]);
  });

  it('swaps a directional to its opposite and adds no directional form', () => {
    expect(buildNearMissForms(addr('14', 'N', 'Oak', 'St'))).toEqual([
      addr('16', 'N', 'Oak', 'St'),
      addr('14A', 'N', 'Oak', 'St'),
      addr('14', '1/2', 'N', 'Oak', 'St'),
      addr('14', 'S', 'Oak', 'St'),
      addr('14', 'N', 'Oak', 'AVE'),
    ]);
  });

  it('changes any suffix other than street to street', () => {
    const forms = buildNearMissForms(addr('14', 'Oak', 'Ave'));
    expect(forms[forms.length - 1]).toBe(addr('14', 'Oak', 'ST'));
  });

  it('leaves out the suffix form when the street has no suffix word', () => {
    expect(buildNearMissForms(addr('14', 'Oak'))).toHaveLength(4);
  });

  it('leaves out the directional form for a lone directional, and the suffix form with it', () => {
    expect(buildNearMissForms(addr('14', 'N'))).toEqual([
      addr('16', 'N'),
      addr('14A', 'N'),
      addr('14', '1/2', 'N'),
    ]);
  });

  it('builds nothing when the address already has a fraction', () => {
    expect(buildNearMissForms(addr('14', '1/2', 'Oak', 'St'))).toEqual([]);
  });

  it('builds nothing when the number already has a letter suffix', () => {
    expect(buildNearMissForms(addr('14A', 'Oak', 'St'))).toEqual([]);
  });

  it('builds nothing when the address has no leading number', () => {
    expect(buildNearMissForms(addr('Oak', 'St'))).toEqual([]);
  });
});

describe('the near-miss count in a run', () => {
  const unknownRow = (address: string): FeedRow => ({
    ...recordedRow,
    PROPERTYADDRESS: address,
    [ROW_ID_PROPERTY]: '719',
  });
  const matched = (kept: FeedRow[]) => ({ state: 'matched', matchedAddress: recorded.matchedAddress, kept });
  const notFound = { state: 'address-not-found' };

  function scriptRun(row: FeedRow, ...results: unknown[]) {
    script.matchAddress.mockReset();
    script.matchAddress.mockResolvedValue(notFound);
    for (const result of results) script.matchAddress.mockResolvedValueOnce(result);
    script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 1, first: 0 });
    script.queryRowAt.mockResolvedValue({ kind: 'row', row });
    return runAccuracy(detroitSpec, 1, { randomInt: () => 0 });
  }

  beforeEach(() => {
    script.matchAddress.mockReset();
    script.querySampleSpace.mockReset();
    script.queryRowAt.mockReset();
  });

  it('tries each built form once, and counts none as matched when no lookup holds the sampled id', async () => {
    const row = unknownRow(addr('14', 'Oak', 'St'));
    const counts = await scriptRun(row, matched([row]));
    expect(counts).toMatchObject({ sameRecord: 1, nearMissTried: 5, nearMissMatched: 0, verdict: 'pass' });
    const typed = script.matchAddress.mock.calls.slice(1).map((c) => c[1]);
    expect(typed).toEqual(buildNearMissForms(addr('14', 'Oak', 'St')).map((form) => `${form}, Detroit, MI`));
  });

  it('counts one near-miss-matched when one form lookup holds the sampled id, and fails the city', async () => {
    const row = unknownRow(addr('14', 'Oak', 'St'));
    const counts = await scriptRun(row, matched([row]), matched([row]));
    expect(counts).toMatchObject({ nearMissTried: 5, nearMissMatched: 1, verdict: 'fail', failReason: 'near-miss-matched' });
  });

  it('does not count a form lookup that holds a different id', async () => {
    const row = unknownRow(addr('14', 'Oak', 'St'));
    const other: FeedRow = { ...row, [ROW_ID_PROPERTY]: '900003' };
    const counts = await scriptRun(row, matched([row]), matched([other]));
    expect(counts).toMatchObject({ nearMissTried: 5, nearMissMatched: 0, verdict: 'pass' });
  });

  it('does not count a form that cannot be built as tried, and makes no lookup for it', async () => {
    const row = unknownRow(addr('14', '1/2', 'Oak', 'St'));
    const counts = await scriptRun(row, matched([row]));
    expect(counts).toMatchObject({ sameRecord: 1, nearMissTried: 0, nearMissMatched: 0 });
    expect(script.matchAddress).toHaveBeenCalledTimes(1);
  });

  it('counts only the forms that can be built, so a lone directional is tried three times', async () => {
    const row = unknownRow(addr('14', 'N'));
    const counts = await scriptRun(row, matched([row]));
    expect(counts.nearMissTried).toBe(3);
    expect(script.matchAddress).toHaveBeenCalledTimes(4);
  });
});

describe('the address shapes', () => {
  const cases: [AddressShape, string][] = [
    ['number-missing-or-zero', addr('Oak', 'St')],
    ['number-missing-or-zero', addr('0', 'Oak', 'St')],
    ['number-missing-or-zero', addr('000', 'Oak', 'St')],
    ['number-range', addr('10-12', 'Oak', 'St')],
    ['number-range', addr('10', '-', '12', 'Oak', 'St')],
    ['fraction', addr('14', '1/2', 'Oak', 'St')],
    ['letter-after-number', addr('14A', 'Oak', 'St')],
    ['unit-word', addr('14', 'Oak', 'St', 'Apt', '3')],
    ['unit-word', addr('14', 'Oak', 'St', 'Rear')],
    ['unit-word', addr('14', 'Oak', 'St', '#3')],
    ['none-of-these', addr('14', 'Oak', 'St')],
    ['none-of-these', addr('14', 'N', 'Oak', 'St')],
  ];

  it.each(cases)('reads %s from a fixed address', (shape, address) => {
    expect(classifyShape(address)).toBe(shape);
  });

  it('has a fixed address for every shape', () => {
    expect(new Set(cases.map(([shape]) => shape))).toEqual(new Set(ADDRESS_SHAPES));
  });

  it.each<[string, AddressShape, string]>([
    ['a missing number beats a unit word', 'number-missing-or-zero', addr('Oak', 'St', 'Apt', '3')],
    ['a zero number beats a fraction', 'number-missing-or-zero', addr('0', '1/2', 'Oak', 'St')],
    ['a range beats a fraction', 'number-range', addr('10-12', '1/2', 'Oak', 'St')],
    ['a fraction beats a letter', 'fraction', addr('14A', '1/2', 'Oak', 'St')],
    ['a letter beats a unit word', 'letter-after-number', addr('14A', 'Oak', 'St', 'Apt', '3')],
  ])('takes the first match in order: %s', (_why, shape, address) => {
    expect(classifyShape(address)).toBe(shape);
  });
});
