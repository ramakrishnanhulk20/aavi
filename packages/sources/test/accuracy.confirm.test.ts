// Does not cover the near-miss form builder, the report text, the markdown and JSON files, the Prove_Command,
// or any real network call: the Feed draw, the matcher and the Geocoder are scripted.
// The classifier, the row check, runAccuracy and main are the real code.
// Rows come from the recorded Detroit fixture, so no home address is written in this file.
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

import { main, runAccuracy } from '../scripts/accuracy.js';
import { rowAddress } from '../src/address.js';
import { ROW_ID_PROPERTY, rowIdOf, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import { specs } from '../src/specs.js';
import type { GeocoderMatch } from '../src/types.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const spec = detroitSpec;
const recorded: GeocoderMatch = fixture('geocode-2-woodward.json').result.addressMatches[0];
const recordedRow: Record<string, unknown> = fixture('feed-candidates-2-woodward.json').features[0].attributes;

const withId = (fields: Record<string, unknown>, id: string): FeedRow => ({ ...recordedRow, ...fields, [ROW_ID_PROPERTY]: id });
const drawnRow = withId({}, '719');
const otherRow = withId({}, '900003');

const OWN_ZIP = String(recorded.addressComponents.zip);
const line = recorded.matchedAddress;
const elsewhere = line.replace('WOODWARD', 'ELSEWHERE');

const matched = (kept: FeedRow[]) => ({
  state: 'matched',
  matchedAddress: line,
  kept,
  diagnostics: {
    candidateCount: kept.length,
    keptCount: kept.length,
    unconfirmedCount: 0,
    candidates: kept.map((row) => ({ rowId: rowIdOf(row) ?? '', verdict: 'keep', addressText: rowAddress(spec, row) ?? '' })),
  },
});
const confirmOf = (text: string) => ({ state: 'confirm-address', choices: [text] });
const choicesOf = (...choices: string[]) => ({ state: 'more-than-one-address', choices });
const refused = { state: 'address-not-found' };

function geocodeGives(rowAddressLine: string) {
  script.geocode.mockImplementation(async (query: string) => {
    const text = query === line ? line : rowAddressLine;
    return { ok: true, matches: [{ matchedAddress: text, addressComponents: { ...recorded.addressComponents, zip: OWN_ZIP } }] };
  });
}

// The first matcher call gets `first`. Each later call (a second lookup or a near-miss form) gets the next
// entry of `later`, and a plain refusal after that.
function matcherGives(first: unknown, ...later: unknown[]) {
  const queue = [first, ...later];
  script.matchAddress.mockReset();
  script.matchAddress.mockImplementation(async () => (queue.length > 0 ? queue.shift() : refused));
}

const run = () => {
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 1, first: 0 });
  script.queryRowAt.mockResolvedValue({ kind: 'row', row: drawnRow });
  return runAccuracy(spec, 1, { randomInt: () => 0 });
};

beforeEach(() => {
  for (const fn of Object.values(script)) fn.mockReset();
  script.queryRowById.mockResolvedValue({ kind: 'none' });
});

describe('a Confirm_Result in the accuracy check', () => {
  it('is confirmed only when the Sampled_Row passes, and then answers', async () => {
    matcherGives(confirmOf(line), matched([drawnRow]));
    geocodeGives(line);
    const counts = await run();
    expect(counts).toMatchObject({ startedAsConfirmAddress: 1, sameRecord: 1, answered: 1, visitorCouldNotPick: 0, verdict: 'pass' });
    expect(script.matchAddress.mock.calls[1]?.[1]).toBe(line);
  });

  it('is visitor-could-not-pick when the Sampled_Row fails, with no second lookup', async () => {
    matcherGives(confirmOf(line), matched([drawnRow]));
    geocodeGives(elsewhere);
    const counts = await run();
    expect(counts).toMatchObject({ startedAsConfirmAddress: 1, visitorCouldNotPick: 1, answered: 0, verdict: 'pass' });
    expect(script.matchAddress).toHaveBeenCalledTimes(1);
  });

  it('asks for no second confirmation when the confirmed line gives a Confirm_Result again', async () => {
    matcherGives(confirmOf(line), confirmOf(line));
    geocodeGives(line);
    const counts = await run();
    expect(counts.nonAnswerCounts['confirm-address']).toBe(1);
    expect(counts).toMatchObject({ visitorCouldNotPick: 0, answered: 0 });
    expect(script.matchAddress).toHaveBeenCalledTimes(2);
  });

  it('asks for no second pick when the picked line gives Choices again', async () => {
    const other = line.replace(OWN_ZIP, '00000');
    matcherGives(choicesOf(line, other), choicesOf(line, other));
    script.geocode.mockImplementation(async (query: string) => {
      const text = query === line || query === other ? query : line;
      const zip = text === other ? '00000' : OWN_ZIP;
      return { ok: true, matches: [{ matchedAddress: text, addressComponents: { ...recorded.addressComponents, zip } }] };
    });
    const counts = await run();
    expect(counts.nonAnswerCounts['more-than-one-address']).toBe(1);
    expect(script.matchAddress).toHaveBeenCalledTimes(2);
  });
});

describe('the started as counts', () => {
  it('counts a Confirm_Result start only under confirm-address', async () => {
    matcherGives(confirmOf(line), matched([drawnRow]));
    geocodeGives(line);
    expect(await run()).toMatchObject({ startedAsConfirmAddress: 1, startedAsMoreThanOneAddress: 0 });
  });

  it('counts a Choices_Result start only under more-than-one-address', async () => {
    matcherGives(choicesOf(line, line.replace(OWN_ZIP, '00000')), matched([drawnRow]));
    geocodeGives(line);
    const counts = await run();
    expect(counts.startedAsMoreThanOneAddress).toBe(1);
    expect(counts.startedAsConfirmAddress).toBe(0);
  });

  it('counts neither when the first lookup answers or refuses', async () => {
    matcherGives(matched([drawnRow]));
    expect(await run()).toMatchObject({ startedAsConfirmAddress: 0, startedAsMoreThanOneAddress: 0 });
    matcherGives(refused);
    expect(await run()).toMatchObject({ startedAsConfirmAddress: 0, startedAsMoreThanOneAddress: 0 });
  });
});

describe('the near-miss counts', () => {
  it('counts near-miss-matched only for a first lookup that answers with the drawn record, and fails the city', async () => {
    // Later calls are near-miss forms: the drawn record, a different record, a Confirm_Result, then refusals.
    matcherGives(matched([drawnRow]), matched([drawnRow]), matched([otherRow]), confirmOf(line));
    const counts = await run();
    expect(counts.nearMissTried).toBeGreaterThanOrEqual(3);
    expect(counts.nearMissMatched).toBe(1);
    expect(counts.nearMissShownForConfirmation).toBe(1);
    expect(counts).toMatchObject({ verdict: 'fail', failReason: 'near-miss-matched' });
  });

  it('counts a Confirm_Result or Choices_Result as shown for confirmation, and does not fail the city', async () => {
    matcherGives(matched([drawnRow]), confirmOf(line), choicesOf(line, elsewhere), matched([otherRow]));
    const counts = await run();
    expect(counts.nearMissShownForConfirmation).toBe(2);
    expect(counts.nearMissMatched).toBe(0);
    expect(counts.verdict).toBe('pass');
  });

  it('counts a refusal in neither count', async () => {
    matcherGives(matched([drawnRow]), refused, { state: 'no-exact-match' });
    const counts = await run();
    expect(counts.nearMissTried).toBeGreaterThanOrEqual(2);
    expect(counts).toMatchObject({ nearMissMatched: 0, nearMissShownForConfirmation: 0, verdict: 'pass' });
  });
});

describe('--all with a city that does not finish', () => {
  it('prints <key> error: <reason> for that city and still runs the others', async () => {
    const keys = [...specs.keys()];
    script.querySampleSpace.mockResolvedValueOnce({ kind: 'failed', reason: 'timeout' });
    script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 1, first: 0 });
    script.queryRowAt.mockResolvedValue({ kind: 'unresolved' });
    const out: string[] = [];
    const err: string[] = [];

    const code = await main(['--all', '1'], { out: (l) => out.push(l), err: (l) => err.push(l) }, { randomInt: () => 0 });

    expect(err).toContain(`${keys[0]} error: timeout`);
    for (const key of keys.slice(1)) expect(out).toContain(`${key} accuracy: pass`);
    expect(out.filter((l) => l.startsWith(`${keys[0]} `))).toEqual([
      `${keys[0]} draws failed timeout 0`,
      `${keys[0]} draws failed transport-limit 0`,
      `${keys[0]} draws failed feed-error 0`,
      `${keys[0]} draws failed bad-shape 0`,
      `${keys[0]} draws failed 0`,
    ]);
    expect(out).toContain('total accuracy: fail');
    expect(code).toBe(1);
  });
});
