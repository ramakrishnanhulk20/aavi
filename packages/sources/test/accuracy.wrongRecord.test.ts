// Does not cover the draw failure counting, the other report lines, the privacy scan of every output line,
// the file writing, or any real network call: the Feed draw, the matcher and the Geocoder are scripted.
// The classifier, the answer builder, the row check, the line builder and runAccuracy are the real code.
// Rows come from the recorded Detroit fixture, and the one changed address is built from parts, so no home
// address is written in this file.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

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
  buildWrongRecordLine,
  formatAccuracyJson,
  runAccuracy,
  type DrawnVerdict,
  type Route,
} from '../scripts/accuracy.js';
import { rowAddress } from '../src/address.js';
import { classifyRecord } from '../src/classify.js';
import { ROW_ID_PROPERTY, rowIdOf, type FeedRow } from '../src/feed.js';
import { detroitSpec, specFor, type RowVerdict } from '../src/index.js';
import type { GeocoderMatch, SourceSpec } from '../src/types.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const spec = detroitSpec;
const recorded: GeocoderMatch = fixture('geocode-2-woodward.json').result.addressMatches[0];
const recordedRow: Record<string, unknown> = fixture('feed-candidates-2-woodward.json').features[0].attributes;

const withId = (fields: Record<string, unknown>, id: string): FeedRow => ({ ...recordedRow, ...fields, [ROW_ID_PROPERTY]: id });

const DRAWN_ID = '719';
const drawnRow = withId({}, DRAWN_ID);
const sameClassRow = withId({}, '900003');
const leadRow = withId({ FEDERALCLASSIFICATION: 'Lead' }, '900001');
const nonLeadRow = withId({ FEDERALCLASSIFICATION: 'Non-Lead' }, '900002');
// A different home: the address field is built from parts.
const otherAddress = [String(7), 'Nowhere', 'Ct'].join(' ');
const otherHomeRow = withId({ PROPERTYADDRESS: otherAddress }, '900004');
// The same text as the drawn row, with other case and spaces around it.
const sameTextRow = withId({ PROPERTYADDRESS: `  ${String(recordedRow.PROPERTYADDRESS).toLowerCase()}  ` }, '900005');

const own = classifyRecord(drawnRow, spec).overall;

type Verdict = Exclude<DrawnVerdict, 'not-a-candidate'>;
const VERDICT_WORDS = DRAWN_VERDICTS.filter((v): v is Verdict => v !== 'not-a-candidate');

const candidateFor = (row: FeedRow, verdict: RowVerdict) => ({
  rowId: rowIdOf(row) ?? '',
  verdict,
  addressText: rowAddress(spec, row) ?? '',
});

function matchedOf(kept: readonly FeedRow[], candidates?: Array<{ rowId: string; verdict: RowVerdict; addressText: string }>, unconfirmed = 0) {
  const list = candidates ?? kept.map((row) => candidateFor(row, 'keep'));
  return {
    state: 'matched' as const,
    matchedAddress: recorded.matchedAddress,
    kept,
    diagnostics: {
      candidateCount: list.length,
      keptCount: kept.length,
      unconfirmedCount: unconfirmed,
      candidates: list,
    },
  };
}

function fields(line: string): Record<string, string> {
  expect(line.startsWith('wrong-record: ')).toBe(true);
  return Object.fromEntries(
    line
      .slice('wrong-record: '.length)
      .split(' ')
      .map((pair) => {
        const at = pair.indexOf('=');
        return [pair.slice(0, at), pair.slice(at + 1)];
      }),
  );
}

const FIELD_ORDER = [
  'route',
  'candidates',
  'kept',
  'unconfirmed',
  'drawn-in-candidates',
  'drawn-verdict',
  'kept-with-drawn-address-text',
  'drawn-city-field',
  'drawn-row-still-readable',
  'class',
];

const cityFieldSpec = (field: string | undefined): SourceSpec => {
  const { cityField: _declared, ...rest } = spec;
  return field === undefined ? rest : { ...rest, cityField: field };
};

const nonAnswer = { state: 'address-not-found' };

function matcherGives(...results: unknown[]) {
  script.matchAddress.mockReset();
  script.matchAddress.mockResolvedValue(nonAnswer);
  for (const result of results) script.matchAddress.mockResolvedValueOnce(result);
}

const OWN_ZIP = String(recorded.addressComponents.zip);
const OTHER_ZIP = '00000';
const ownChoice = recorded.matchedAddress;
const otherChoice = ownChoice.replace(OWN_ZIP, OTHER_ZIP);
const elsewhere = ownChoice.replace('WOODWARD', 'ELSEWHERE');

const match = (matchedAddress: string, zip: string) => ({
  ok: true,
  matches: [{ matchedAddress, addressComponents: { ...recorded.addressComponents, zip } }],
});

function geocoderFor(rowReply: (zip: string) => unknown) {
  script.geocode.mockImplementation(async (query: string) => {
    if (query === ownChoice) return match(ownChoice, OWN_ZIP);
    if (query === otherChoice) return match(otherChoice, OTHER_ZIP);
    return rowReply(query.slice(query.lastIndexOf(' ') + 1));
  });
}

const lines: string[] = [];
async function run(row: FeedRow) {
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 1, first: 0 });
  script.queryRowAt.mockResolvedValue({ kind: 'row', row });
  lines.length = 0;
  return runAccuracy(spec, 1, { randomInt: () => 0 }, undefined, (l) => lines.push(l));
}

const build = (matched: ReturnType<typeof matchedOf>, route: Route = 'direct', s: SourceSpec = spec, row: FeedRow = drawnRow) =>
  buildWrongRecordLine(s, row, DRAWN_ID, matched, route, own, {});

beforeEach(() => {
  script.geocode.mockReset();
  script.geocode.mockResolvedValue({ ok: true, matches: [] });
  script.matchAddress.mockReset();
  script.querySampleSpace.mockReset();
  script.queryRowAt.mockReset();
  script.queryRowById.mockReset();
  script.queryRowById.mockResolvedValue({ kind: 'row', row: drawnRow });
});

describe('the line as a whole', () => {
  it('holds each field once, in the fixed order, with fixed words and counts', async () => {
    const { line } = await build(matchedOf([sameClassRow]));
    expect(line).toMatch(
      /^wrong-record: route=direct candidates=1 kept=1 unconfirmed=0 drawn-in-candidates=no drawn-verdict=not-a-candidate kept-with-drawn-address-text=1 drawn-city-field=none drawn-row-still-readable=yes class=same$/,
    );
    expect(Object.keys(fields(line))).toEqual(FIELD_ORDER);
  });

  it('holds no address, row id or raw value', async () => {
    const { line } = await build(matchedOf([sameClassRow]));
    expect(line).not.toContain(DRAWN_ID);
    expect(line).not.toContain('900003');
    expect(line.toUpperCase()).not.toContain(String(recordedRow.PROPERTYADDRESS).toUpperCase());
  });
});

describe('route', () => {
  it('is direct when the first matcher call matched', async () => {
    matcherGives(matchedOf([sameClassRow]));
    const counts = await run(drawnRow);
    expect(lines).toHaveLength(1);
    expect(fields(lines[0] as string).route).toBe('direct');
    expect(counts.wrongRecordByRoute).toEqual({ direct: 1, confirmed: 0, picked: 0 });
  });

  it('is confirmed when it matched after a Confirm_Result', async () => {
    matcherGives({ state: 'confirm-address', choices: [ownChoice] }, matchedOf([sameClassRow]));
    geocoderFor((zip) => match(ownChoice, zip));
    const counts = await run(drawnRow);
    expect(lines).toHaveLength(1);
    expect(fields(lines[0] as string).route).toBe('confirmed');
    expect(counts.wrongRecordByRoute).toEqual({ direct: 0, confirmed: 1, picked: 0 });
  });

  it('is picked when it matched after a Choices_Result', async () => {
    matcherGives({ state: 'more-than-one-address', choices: [ownChoice, otherChoice] }, matchedOf([sameClassRow]));
    geocoderFor((zip) => (zip === OWN_ZIP ? match(ownChoice, zip) : match(elsewhere, zip)));
    const counts = await run(drawnRow);
    expect(lines).toHaveLength(1);
    expect(fields(lines[0] as string).route).toBe('picked');
    expect(counts.wrongRecordByRoute).toEqual({ direct: 0, confirmed: 0, picked: 1 });
  });

  it.each(ROUTES)('prints %s exactly as given to the builder', async (route) => {
    const { line } = await build(matchedOf([sameClassRow]), route);
    expect(fields(line).route).toBe(route);
  });
});

describe('the counts from the diagnostics', () => {
  it('copies candidates, kept and unconfirmed', async () => {
    const candidates = [
      candidateFor(sameClassRow, 'keep'),
      candidateFor(leadRow, 'keep'),
      candidateFor(nonLeadRow, 'unconfirmed-zip-unusable'),
      candidateFor(otherHomeRow, 'drop-town-differs'),
    ];
    const { line } = await build(matchedOf([sameClassRow, leadRow], candidates, 1));
    expect(fields(line)).toMatchObject({ candidates: '4', kept: '2', unconfirmed: '1' });
  });
});

describe('drawn-in-candidates and drawn-verdict', () => {
  it('is no, with not-a-candidate, when the drawn row is missing from the candidates', async () => {
    const { line, drawnVerdict } = await build(matchedOf([sameClassRow]));
    expect(fields(line)).toMatchObject({ 'drawn-in-candidates': 'no', 'drawn-verdict': 'not-a-candidate' });
    expect(drawnVerdict).toBe('not-a-candidate');
  });

  it.each(VERDICT_WORDS)('is yes, with %s, when the drawn row is a candidate with that verdict', async (word) => {
    const candidates = [candidateFor(sameClassRow, 'keep'), candidateFor(drawnRow, word)];
    const { line, drawnVerdict } = await build(matchedOf([sameClassRow], candidates));
    expect(fields(line)).toMatchObject({ 'drawn-in-candidates': 'yes', 'drawn-verdict': word });
    expect(drawnVerdict).toBe(word);
  });
});

describe('kept-with-drawn-address-text', () => {
  it('counts each kept row with the drawn address text', async () => {
    const { line } = await build(matchedOf([sameClassRow, leadRow, nonLeadRow]));
    expect(fields(line)['kept-with-drawn-address-text']).toBe('3');
  });

  it('counts zero when every kept row is a different home', async () => {
    const { line } = await build(matchedOf([otherHomeRow]));
    expect(fields(line)['kept-with-drawn-address-text']).toBe('0');
  });

  it('compares after trimming and upper-casing only', async () => {
    const { line } = await build(matchedOf([sameTextRow, otherHomeRow]));
    expect(fields(line)['kept-with-drawn-address-text']).toBe('1');
  });

  it('counts only kept rows, not the other candidates', async () => {
    const candidates = [candidateFor(sameClassRow, 'keep'), candidateFor(leadRow, 'drop-zip-differs')];
    const { line } = await build(matchedOf([sameClassRow], candidates));
    expect(fields(line)['kept-with-drawn-address-text']).toBe('1');
  });
});

describe('drawn-city-field', () => {
  const FIELD = 'LOCALITY_CITY_FIELD';
  const matched = matchedOf([sameClassRow]);

  it('is present when the spec declares the field and the row has a value', async () => {
    const { line } = await build(matched, 'direct', cityFieldSpec(FIELD), { ...drawnRow, [FIELD]: 'Detroit' });
    expect(fields(line)['drawn-city-field']).toBe('present');
  });

  it.each([
    ['an empty text', ''],
    ['spaces only', '   '],
    ['a missing value', undefined],
    ['a null value', null],
  ])('is blank when the spec declares the field and the row has %s', async (_name, value) => {
    const row: FeedRow = { ...drawnRow };
    if (value !== undefined) (row as Record<string, unknown>)[FIELD] = value;
    const { line } = await build(matched, 'direct', cityFieldSpec(FIELD), row);
    expect(fields(line)['drawn-city-field']).toBe('blank');
  });

  it('is none when the spec declares no cityField, even if locality.city is set', async () => {
    const s: SourceSpec = { ...cityFieldSpec(undefined), locality: { city: FIELD, state: spec.locality.state, stateFips: spec.locality.stateFips } };
    const { line } = await build(matched, 'direct', s, { ...drawnRow, [FIELD]: 'Detroit' });
    expect(fields(line)['drawn-city-field']).toBe('none');
  });

  // Detroit declares no cityField, so the real-spec check uses Denver, which does.
  it('reads the real field named by cityField in a real spec, present or blank and not always blank', async () => {
    const denver = specFor('denver') as SourceSpec;
    const field = denver.cityField as string;
    expect(field).toBeDefined();
    expect(field).not.toBe(denver.locality.city);
    const present = await build(matched, 'direct', denver, { ...drawnRow, [field]: 'Denver' });
    expect(fields(present.line)['drawn-city-field']).toBe('present');
    const blank = await build(matched, 'direct', denver, { ...drawnRow, [field]: '  ' });
    expect(fields(blank.line)['drawn-city-field']).toBe('blank');
  });
});

describe('drawn-row-still-readable', () => {
  const matched = matchedOf([sameClassRow]);

  it('is yes when the extra read returns the row, and the read asks for the drawn id', async () => {
    const { line } = await build(matched);
    expect(fields(line)['drawn-row-still-readable']).toBe('yes');
    expect(script.queryRowById).toHaveBeenCalledTimes(1);
    expect(script.queryRowById.mock.calls[0]?.[1]).toBe(DRAWN_ID);
  });

  it('is no when the row is no longer readable', async () => {
    script.queryRowById.mockResolvedValue({ kind: 'none' });
    const { line } = await build(matched);
    expect(fields(line)['drawn-row-still-readable']).toBe('no');
  });

  it.each(['timeout', 'transport-limit', 'feed-error', 'bad-shape'] as const)(
    'is no when the extra read fails with %s',
    async (reason) => {
      script.queryRowById.mockResolvedValue({ kind: 'failed', reason });
      const { line } = await build(matched);
      expect(fields(line)['drawn-row-still-readable']).toBe('no');
    },
  );

  it('is no when the extra read throws', async () => {
    script.queryRowById.mockRejectedValue(new Error('down'));
    const { line } = await build(matched);
    expect(fields(line)['drawn-row-still-readable']).toBe('no');
  });

  it('does not count a draw failure or end the city when the extra read fails', async () => {
    script.queryRowById.mockResolvedValue({ kind: 'failed', reason: 'timeout' });
    matcherGives(matchedOf([sameClassRow]));
    const counts = await run(drawnRow);
    expect(lines).toHaveLength(1);
    expect(fields(lines[0] as string)['drawn-row-still-readable']).toBe('no');
    expect(counts).toMatchObject({ drawn: 1, drawFailuresTotal: 0, wrongRecord: 1 });
  });

  it('reads the drawn row once more only for a wrong record', async () => {
    matcherGives(matchedOf([drawnRow]));
    const counts = await run(drawnRow);
    expect(counts.sameRecord).toBe(1);
    expect(lines).toHaveLength(0);
    expect(script.queryRowById).not.toHaveBeenCalled();
  });
});

describe('class', () => {
  it('is same when the answer holds the drawn row class', async () => {
    const { line } = await build(matchedOf([sameClassRow]));
    expect(fields(line).class).toBe('same');
  });

  it('is answer-more-severe when the kept rows read worse than the drawn row', async () => {
    const { line } = await build(matchedOf([leadRow]));
    expect(fields(line).class).toBe('answer-more-severe');
  });

  it('is answer-less-severe when the kept rows read better than the drawn row', async () => {
    const { line } = await build(matchedOf([nonLeadRow]));
    expect(fields(line).class).toBe('answer-less-severe');
  });
});

describe('every field together', () => {
  const routeArb = fc.constantFrom(...ROUTES);
  const verdictArb = fc.constantFrom(...DRAWN_VERDICTS);
  const readArb = fc.constantFrom('row', 'none', 'failed', 'throws');
  const cityArb = fc.constantFrom('present', 'blank', 'none');
  const keptArb = fc.constantFrom(
    { kept: [sameClassRow], class: 'same' },
    { kept: [leadRow], class: 'answer-more-severe' },
    { kept: [nonLeadRow], class: 'answer-less-severe' },
  );

  /**
   * **Validates: Requirements 25.2, 25.3, 25.4, 25.5, 25.6, 25.8, 25.9, 25.10, 25.12**
   */
  it('gives each field the value its rule names, for any route, verdict, read, city field and class', async () => {
    await fc.assert(
      fc.asyncProperty(
        routeArb,
        verdictArb,
        readArb,
        cityArb,
        keptArb,
        fc.nat(5),
        fc.nat(5),
        async (route, verdict, read, city, keptCase, extraCandidates, unconfirmed) => {
          script.queryRowById.mockReset();
          if (read === 'row') script.queryRowById.mockResolvedValue({ kind: 'row', row: drawnRow });
          else if (read === 'none') script.queryRowById.mockResolvedValue({ kind: 'none' });
          else if (read === 'failed') script.queryRowById.mockResolvedValue({ kind: 'failed', reason: 'timeout' });
          else script.queryRowById.mockRejectedValue(new Error('down'));

          const candidates = keptCase.kept.map((row) => candidateFor(row, 'keep'));
          for (let i = 0; i < extraCandidates; i += 1) candidates.push(candidateFor(withId({}, `8000${i}`), 'drop-zip-differs'));
          if (verdict !== 'not-a-candidate') candidates.push(candidateFor(drawnRow, verdict));

          const FIELD = 'LOCALITY_CITY_FIELD';
          const s = cityFieldSpec(city === 'none' ? undefined : FIELD);
          const row: FeedRow = city === 'present' ? { ...drawnRow, [FIELD]: 'Detroit' } : { ...drawnRow };

          const built = await build(matchedOf(keptCase.kept, candidates, unconfirmed), route, s, row);
          const got = fields(built.line);

          expect(Object.keys(got)).toEqual(FIELD_ORDER);
          expect(got.route).toBe(route);
          expect(got.candidates).toBe(String(candidates.length));
          expect(got.kept).toBe(String(keptCase.kept.length));
          expect(got.unconfirmed).toBe(String(unconfirmed));
          expect(got['drawn-in-candidates']).toBe(verdict === 'not-a-candidate' ? 'no' : 'yes');
          expect(got['drawn-verdict']).toBe(verdict);
          expect(built.drawnVerdict).toBe(verdict);
          expect(got['kept-with-drawn-address-text']).toBe(String(keptCase.kept.length));
          expect(got['drawn-city-field']).toBe(city);
          expect(got['drawn-row-still-readable']).toBe(read === 'row' ? 'yes' : 'no');
          expect(got.class).toBe(keptCase.class);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('the verdict and the Accuracy_Files', () => {
  it('fails the city with wrong-record, and the line changes no verdict', async () => {
    matcherGives(matchedOf([sameClassRow]));
    const counts = await run(drawnRow);
    expect(counts).toMatchObject({ wrongRecord: 1, sameRecord: 0, answered: 1, verdict: 'fail', failReason: 'wrong-record' });
  });

  it('still fails the city when the drawn row is unreadable and the answer reads worse', async () => {
    script.queryRowById.mockResolvedValue({ kind: 'none' });
    matcherGives(matchedOf([leadRow]));
    const counts = await run(drawnRow);
    expect(counts).toMatchObject({ wrongRecord: 1, verdict: 'fail', failReason: 'wrong-record' });
  });

  it.each(VERDICT_WORDS)('counts a wrong record with drawn-verdict %s in the per-verdict counts', async (word) => {
    matcherGives(matchedOf([sameClassRow], [candidateFor(sameClassRow, 'keep'), candidateFor(drawnRow, word)]));
    const counts = await run(drawnRow);
    expect(counts.wrongRecordByDrawnVerdict[word]).toBe(1);
    expect(DRAWN_VERDICTS.reduce((sum, w) => sum + counts.wrongRecordByDrawnVerdict[w], 0)).toBe(1);
  });

  it('writes the per-route and per-verdict counts for each city and the total to the JSON', async () => {
    matcherGives(matchedOf([sameClassRow]));
    const direct = await run(drawnRow);
    matcherGives(
      { state: 'confirm-address', choices: [ownChoice] },
      matchedOf([sameClassRow], [candidateFor(drawnRow, 'drop-zip-differs')]),
    );
    geocoderFor((zip) => match(ownChoice, zip));
    const confirmed = await run(drawnRow);

    const cities = [
      { ...direct, key: 'one' },
      { ...confirmed, key: 'two' },
    ];
    const json = JSON.parse(formatAccuracyJson(cities, '2025-01-01T00:00:00Z', 1, '9.8.7-test'));

    expect(json.cities[0].wrongRecordByRoute).toEqual({ direct: 1, confirmed: 0, picked: 0 });
    expect(json.cities[0].wrongRecordByDrawnVerdict['not-a-candidate']).toBe(1);
    expect(json.cities[1].wrongRecordByRoute).toEqual({ direct: 0, confirmed: 1, picked: 0 });
    expect(json.cities[1].wrongRecordByDrawnVerdict['drop-zip-differs']).toBe(1);
    expect(json.total.wrongRecord).toBe(2);
    expect(json.total.wrongRecordByRoute).toEqual({ direct: 1, confirmed: 1, picked: 0 });
    expect(json.total.wrongRecordByDrawnVerdict).toMatchObject({ 'not-a-candidate': 1, 'drop-zip-differs': 1, keep: 0 });
    expect(json.verdict).toBe('fail');
  });
});
