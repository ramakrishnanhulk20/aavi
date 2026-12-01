// Does not cover the near-miss forms, the report text, the verdict rule alone, the draw of many rows,
// the file writing, or any real network call: the Feed draw, the matcher and the Geocoder are scripted.
// The classifier, the answer builder, the row check and runAccuracy itself are the real code.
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

import { runAccuracy, NON_ANSWER_STATES } from '../scripts/accuracy.js';
import { rowAddress } from '../src/address.js';
import { ROW_ID_PROPERTY, rowIdOf, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import type { GeocoderMatch, NonAnswerState } from '../src/types.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const spec = detroitSpec;
const recorded: GeocoderMatch = fixture('geocode-2-woodward.json').result.addressMatches[0];
const recordedRow: Record<string, unknown> = fixture('feed-candidates-2-woodward.json').features[0].attributes;

const withId = (fields: Record<string, unknown>, id: string): FeedRow => ({ ...recordedRow, ...fields, [ROW_ID_PROPERTY]: id });

// The recorded row reads "unknown". The other rows differ only in their whole-line class.
const unknownRow = withId({}, '719');
const leadRow = withId({ FEDERALCLASSIFICATION: 'Lead' }, '900001');
const nonLeadRow = withId({ FEDERALCLASSIFICATION: 'Non-Lead' }, '900002');
const otherRow = withId({}, '900003');

const diagnosticsOf = (kept: FeedRow[]) => ({
  candidateCount: kept.length,
  keptCount: kept.length,
  unconfirmedCount: 0,
  candidates: kept.map((row) => ({ rowId: rowIdOf(row) ?? '', verdict: 'keep', addressText: rowAddress(spec, row) ?? '' })),
});
const matched = (kept: FeedRow[]) => ({
  state: 'matched',
  matchedAddress: recorded.matchedAddress,
  kept,
  diagnostics: diagnosticsOf(kept),
});
const confirmOf = (line: string) => ({ state: 'confirm-address', choices: [line] });
const choicesOf = (...choices: string[]) => ({ state: 'more-than-one-address', choices });

const OWN_ZIP = String(recorded.addressComponents.zip);
const OTHER_ZIP = '00000';
const ownChoice = recorded.matchedAddress;
const otherChoice = ownChoice.replace(OWN_ZIP, OTHER_ZIP);
// What the Geocoder says about the drawn row's address when it is put in the other ZIP: a different home.
const elsewhere = ownChoice.replace('WOODWARD', 'ELSEWHERE');

function match(matchedAddress: string, zip: string): { ok: true; matches: GeocoderMatch[] } {
  return {
    ok: true,
    matches: [{ matchedAddress, addressComponents: { ...recorded.addressComponents, zip }, geo: null, point: null }],
  };
}

// The Geocoder script for the visitor's pick. A Choice's own text gives that Choice's locality. The drawn
// row's address in a ZIP gives whatever `rowReply` says for that ZIP.
function geocoderFor(rowReply: (zip: string) => unknown) {
  script.geocode.mockImplementation(async (query: string) => {
    if (query === ownChoice) return match(ownChoice, OWN_ZIP);
    if (query === otherChoice) return match(otherChoice, OTHER_ZIP);
    return rowReply(query.slice(query.lastIndexOf(' ') + 1));
  });
}

const nonAnswer = { state: 'address-not-found' };

// The first call to the matcher gets the first result. Any later call, such as a near-miss form, finds nothing.
function matcherGives(...results: unknown[]) {
  script.matchAddress.mockReset();
  script.matchAddress.mockResolvedValue(nonAnswer);
  for (const result of results) script.matchAddress.mockResolvedValueOnce(result);
}

function drawGives(drawn: unknown) {
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 1, first: 0 });
  script.queryRowAt.mockResolvedValue(drawn);
}

const lines: string[] = [];
const run = (row: FeedRow, s = spec) => {
  drawGives({ kind: 'row', row });
  lines.length = 0;
  return runAccuracy(s, 1, { randomInt: () => 0 }, undefined, (l) => lines.push(l));
};

beforeEach(() => {
  script.geocode.mockReset();
  script.geocode.mockResolvedValue({ ok: true, matches: [] });
  script.matchAddress.mockReset();
  script.querySampleSpace.mockReset();
  script.queryRowAt.mockReset();
  script.queryRowById.mockReset();
  script.queryRowById.mockResolvedValue({ kind: 'row', row: unknownRow });
});

describe('a matched result', () => {
  it('is same-record, with the same class, when the kept row is the drawn row', async () => {
    matcherGives(matched([unknownRow]));
    const counts = await run(unknownRow);
    expect(counts).toMatchObject({ drawn: 1, answered: 1, sameRecord: 1, classSame: 1, wrongRecord: 0, verdict: 'pass' });
  });

  it('is wrong-record, and fails the city, when the kept rows hold a different row id', async () => {
    matcherGives(matched([otherRow]));
    const counts = await run(unknownRow);
    expect(counts).toMatchObject({ answered: 1, wrongRecord: 1, sameRecord: 0, verdict: 'fail', failReason: 'wrong-record' });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^wrong-record: /);
    expect(script.queryRowById).toHaveBeenCalledTimes(1);
  });

  it('compares more severe when a second kept record is worse, and passes because there are many records', async () => {
    matcherGives(matched([unknownRow, leadRow]));
    const counts = await run(unknownRow);
    expect(counts).toMatchObject({
      sameRecord: 1,
      classMoreSevere: 1,
      classMoreSevereMultiRecord: 1,
      classSame: 0,
      verdict: 'pass',
    });
  });

  it('compares more severe from one record, and fails the city', async () => {
    matcherGives(matched([withId({ FEDERALCLASSIFICATION: 'Lead' }, '719')]));
    const counts = await run(unknownRow);
    expect(counts).toMatchObject({
      classMoreSevere: 1,
      classMoreSevereMultiRecord: 0,
      verdict: 'fail',
      failReason: 'more-severe-one-record',
    });
  });

  it('compares less severe when the answer reads lower than the drawn row, and fails the city', async () => {
    matcherGives(matched([withId({ FEDERALCLASSIFICATION: 'Non-Lead' }, '900001')]));
    const counts = await run(leadRow);
    expect(counts).toMatchObject({ sameRecord: 1, classLessSevere: 1, verdict: 'fail', failReason: 'less-severe' });
  });
});

describe('a non-answer', () => {
  const direct = NON_ANSWER_STATES.filter((s) => s !== 'more-than-one-address' && s !== 'confirm-address');

  it.each(direct)('%s is counted under its own name and is not a failure', async (state: NonAnswerState) => {
    matcherGives({ state });
    const counts = await run(unknownRow);
    expect(counts.nonAnswerCounts[state]).toBe(1);
    expect(NON_ANSWER_STATES.reduce((sum, s) => sum + counts.nonAnswerCounts[s], 0)).toBe(1);
    expect(counts).toMatchObject({ answered: 0, sameRecord: 0, wrongRecord: 0, verdict: 'pass' });
  });

  it('is source-unavailable when the Geocoder fails while a Choice is being checked', async () => {
    matcherGives(choicesOf(ownChoice, otherChoice));
    geocoderFor((zip) => (zip === OWN_ZIP ? { ok: false, reason: 'timeout' } : match(elsewhere, zip)));
    const counts = await run(unknownRow);
    expect(counts.nonAnswerCounts['source-unavailable']).toBe(1);
    expect(counts.visitorCouldNotPick).toBe(0);
  });
});

describe('a row that cannot be looked up', () => {
  it('is unresolved when the draw cannot give the row, and the matcher is never called', async () => {
    drawGives({ kind: 'unresolved' });
    const counts = await runAccuracy(spec, 1, { randomInt: () => 0 });
    expect(counts).toMatchObject({ drawn: 1, unresolved: 1, answered: 0, verdict: 'pass' });
    expect(script.matchAddress).not.toHaveBeenCalled();
  });

  it('is unresolved when the row has no row id', async () => {
    const { [ROW_ID_PROPERTY]: _id, ...noId } = unknownRow as Record<string, unknown>;
    const counts = await run(noId);
    expect(counts.unresolved).toBe(1);
    expect(script.matchAddress).not.toHaveBeenCalled();
  });

  it('is unresolved, with no Geocoder call, when the spec has no ZIP field and no locality city', async () => {
    const bare = { ...spec, locality: { state: spec.locality.state, stateFips: spec.locality.stateFips } };
    const counts = await run(unknownRow, bare);
    expect(counts).toMatchObject({ drawn: 1, unresolved: 1, visitorCouldNotPick: 0 });
    expect(script.matchAddress).not.toHaveBeenCalled();
    expect(script.geocode).not.toHaveBeenCalled();
  });
});

describe('a draw that fails', () => {
  const sizeThree = () => script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 3, first: 0 });

  it.each(['timeout', 'transport-limit', 'feed-error', 'bad-shape'] as const)(
    'counts one %s failure and goes on to the next draw',
    async (reason) => {
      sizeThree();
      script.queryRowAt
        .mockResolvedValueOnce({ kind: 'failed', reason })
        .mockResolvedValue({ kind: 'unresolved' });
      const counts = await runAccuracy(spec, 3, { randomInt: () => 0 });
      expect(counts.drawFailures[reason]).toBe(1);
      expect(counts.drawFailuresTotal).toBe(1);
      expect(counts.unresolved).toBe(2);
      expect(script.queryRowAt).toHaveBeenCalledTimes(3);
    },
  );

  it('counts an error draw under feed-error', async () => {
    sizeThree();
    script.queryRowAt.mockResolvedValueOnce({ kind: 'error' }).mockResolvedValue({ kind: 'unresolved' });
    const counts = await runAccuracy(spec, 3, { randomInt: () => 0 });
    expect(counts.drawFailures['feed-error']).toBe(1);
    expect(counts.drawFailuresTotal).toBe(1);
  });

  it('ends the city with too-many-failed-draws above the cap of max(3, 10 percent)', async () => {
    script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 10, first: 0 });
    script.queryRowAt.mockResolvedValue({ kind: 'failed', reason: 'timeout' });
    await expect(runAccuracy(spec, 10, { randomInt: () => 0 })).rejects.toMatchObject({ kind: 'too-many-failed-draws' });
    expect(script.queryRowAt).toHaveBeenCalledTimes(4);
  });

  it('still finishes the city when the failures sit exactly at the cap', async () => {
    script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 10, first: 0 });
    script.queryRowAt
      .mockResolvedValueOnce({ kind: 'failed', reason: 'timeout' })
      .mockResolvedValueOnce({ kind: 'failed', reason: 'timeout' })
      .mockResolvedValueOnce({ kind: 'failed', reason: 'timeout' })
      .mockResolvedValue({ kind: 'unresolved' });
    const counts = await runAccuracy(spec, 10, { randomInt: () => 0 });
    expect(counts.drawFailuresTotal).toBe(3);
  });

  it('ends the city at once when the space read fails, with no row drawn', async () => {
    script.querySampleSpace.mockResolvedValue({ kind: 'failed', reason: 'timeout' });
    await expect(runAccuracy(spec, 3, { randomInt: () => 0 })).rejects.toMatchObject({ kind: 'timeout' });
    expect(script.queryRowAt).not.toHaveBeenCalled();
  });
});

describe('the visitor pick', () => {
  it('takes only the Choice that the drawn row gives, by its own address and locality', async () => {
    matcherGives(choicesOf(ownChoice, otherChoice), matched([unknownRow]));
    geocoderFor((zip) => (zip === OWN_ZIP ? match(ownChoice, zip) : match(elsewhere, zip)));

    const counts = await run(unknownRow);

    expect(counts).toMatchObject({ sameRecord: 1, classSame: 1, visitorCouldNotPick: 0, choicesZipOrTownOnly: 1 });
    expect(script.matchAddress.mock.calls[1]?.[1]).toBe(ownChoice);
    expect(script.matchAddress.mock.calls.map((c) => c[1])).not.toContain(otherChoice);
    // One locality call and one row call for each of the two Choices.
    expect(script.geocode).toHaveBeenCalledTimes(4);
  });

  it('is visitor-could-not-pick when no Choice equals the row, with no second matcher call', async () => {
    matcherGives(choicesOf(ownChoice, otherChoice), matched([unknownRow]));
    geocoderFor((zip) => match(elsewhere, zip));

    const counts = await run(unknownRow);

    expect(counts).toMatchObject({ visitorCouldNotPick: 1, sameRecord: 0, answered: 0, verdict: 'pass' });
    expect(script.matchAddress).toHaveBeenCalledTimes(1);
  });

  it('is visitor-could-not-pick when the row equals more than one Choice, so nothing is taken by position', async () => {
    matcherGives(choicesOf(ownChoice, otherChoice), matched([unknownRow]));
    geocoderFor((zip) => match(zip === OWN_ZIP ? ownChoice : otherChoice, zip));

    const counts = await run(unknownRow);

    expect(counts.visitorCouldNotPick).toBe(1);
    expect(script.matchAddress).toHaveBeenCalledTimes(1);
  });

  it('gives more-than-one-address, and makes no second pick, when the second result is Choices again', async () => {
    matcherGives(choicesOf(ownChoice, otherChoice), choicesOf(ownChoice, otherChoice));
    geocoderFor((zip) => (zip === OWN_ZIP ? match(ownChoice, zip) : match(elsewhere, zip)));

    const counts = await run(unknownRow);

    expect(counts.nonAnswerCounts['more-than-one-address']).toBe(1);
    expect(counts).toMatchObject({ visitorCouldNotPick: 0, answered: 0, verdict: 'pass' });
    expect(script.matchAddress).toHaveBeenCalledTimes(2);
    // The Geocoder was asked only for the first pick: two Choices, two calls each.
    expect(script.geocode).toHaveBeenCalledTimes(4);
  });
});

describe('a confirm-address result', () => {
  it('is confirmed when the drawn row passes, then answers, and counts the start', async () => {
    matcherGives(confirmOf(ownChoice), matched([unknownRow]));
    geocoderFor((zip) => match(ownChoice, zip));

    const counts = await run(unknownRow);

    expect(counts).toMatchObject({ startedAsConfirmAddress: 1, startedAsMoreThanOneAddress: 0, sameRecord: 1, visitorCouldNotPick: 0, verdict: 'pass' });
    expect(counts.choicesZipOrTownOnly + counts.choicesStreetDiffer).toBe(0);
    expect(script.matchAddress.mock.calls[1]?.[1]).toBe(ownChoice);
    expect(script.geocode).toHaveBeenCalledTimes(2);
  });

  it('is visitor-could-not-pick when the drawn row fails the check, with no second matcher call', async () => {
    matcherGives(confirmOf(ownChoice), matched([unknownRow]));
    geocoderFor((zip) => match(elsewhere, zip));

    const counts = await run(unknownRow);

    expect(counts).toMatchObject({ startedAsConfirmAddress: 1, visitorCouldNotPick: 1, answered: 0, verdict: 'pass' });
    expect(script.matchAddress).toHaveBeenCalledTimes(1);
  });

  it('gives confirm-address, with no second confirmation, when the second result is a Confirm_Result again', async () => {
    matcherGives(confirmOf(ownChoice), confirmOf(ownChoice));
    geocoderFor((zip) => match(ownChoice, zip));

    const counts = await run(unknownRow);

    expect(counts.nonAnswerCounts['confirm-address']).toBe(1);
    expect(counts).toMatchObject({ startedAsConfirmAddress: 1, visitorCouldNotPick: 0, answered: 0, verdict: 'pass' });
    expect(script.matchAddress).toHaveBeenCalledTimes(2);
  });

  it('counts a Choices_Result start under its own name', async () => {
    matcherGives(choicesOf(ownChoice, otherChoice), matched([unknownRow]));
    geocoderFor((zip) => (zip === OWN_ZIP ? match(ownChoice, zip) : match(elsewhere, zip)));

    const counts = await run(unknownRow);

    expect(counts).toMatchObject({ startedAsMoreThanOneAddress: 1, startedAsConfirmAddress: 0 });
  });

});
