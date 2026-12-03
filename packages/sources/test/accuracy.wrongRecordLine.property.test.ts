// Does not cover when the command prints the line, the per-route counts in the files, or a real read.
// The Matched_Result is built by hand and the by-id read is scripted. buildWrongRecordLine is the real code.
// Addresses, row ids and raw values are built from parts, so no address literal is written in this file.
import fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const script = vi.hoisted(() => ({ queryRowById: vi.fn() }));

vi.mock('../src/feed.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/feed.js')>()),
  queryRowById: script.queryRowById,
}));

import { ROUTES, buildWrongRecordLine } from '../scripts/accuracy.js';
import type { DrawnVerdict, Route } from '../scripts/accuracy.js';
import { SEVERITY_ORDER, classifyRecord } from '../src/classify.js';
import type { RowVerdict } from '../src/confirm.js';
import { ROW_ID_PROPERTY, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import type { MatchResult } from '../src/lookup.js';
import type { Class, SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

type Matched = Extract<MatchResult, { state: 'matched' }>;

const VERDICTS: readonly RowVerdict[] = [
  'keep',
  'drop-town-differs',
  'drop-zip-differs',
  'drop-geocodes-elsewhere',
  'drop-fraction-differs',
  'unconfirmed-town-unusable',
  'unconfirmed-zip-unusable',
  'unconfirmed-address-unusable',
  'unconfirmed-geocoder-matches-not-one',
];
const FEDERAL: readonly string[] = ['Lead', 'Galvanized', 'Lead Status Unknown', 'Non-Lead'];
const CITY_FIELD = 'TOWN';
const specWithCity: SourceSpec = { ...detroitSpec, cityField: CITY_FIELD };
const { cityField: _none, ...detroitWithoutCityField } = detroitSpec;
const specWithoutCity: SourceSpec = detroitWithoutCityField;

const word = fc.stringMatching(/^[A-Z]{4,9}$/);
const addressText = fc
  .tuple(fc.integer({ min: 100, max: 99999 }), word, fc.constantFrom('', ' ', '  '), fc.boolean())
  .map(([n, w, pad, lower]) => {
    const text = [String(n), w].join(' ');
    return { canonical: text, shown: `${pad}${lower ? text.toLowerCase() : text}${pad}` };
  });
const rowIdText = fc.integer({ min: 100000, max: 999999 }).map((n) => `ID${n}`);
const secret = fc.stringMatching(/^[a-z]{12,16}$/).map((s) => `RAW${s}`);

const reread = fc.constantFrom<'row' | 'none' | 'unresolved' | 'error' | 'failed' | 'throws'>(
  'row',
  'none',
  'unresolved',
  'error',
  'failed',
  'throws',
);

const scenario = fc.record({
  route: fc.constantFrom<Route>(...ROUTES),
  own: addressText,
  ownId: rowIdText,
  ownClass: fc.constantFrom<Class>(...SEVERITY_ORDER),
  cityValue: fc.constantFrom<unknown>('Detroit', '', '   ', null, undefined, 42),
  cityDeclared: fc.boolean(),
  drawnIsCandidate: fc.boolean(),
  drawnVerdict: fc.constantFrom<RowVerdict>(...VERDICTS),
  others: fc.array(
    fc.record({ id: rowIdText, verdict: fc.constantFrom<RowVerdict>(...VERDICTS), text: addressText }),
    { maxLength: 6 },
  ),
  kept: fc.array(
    fc.record({ id: rowIdText, text: addressText, sameText: fc.boolean(), federal: fc.constantFrom(...FEDERAL) }),
    { maxLength: 5 },
  ),
  extra: fc.record({ unconfirmed: fc.nat({ max: 9 }), candidates: fc.nat({ max: 30 }), keptCount: fc.nat({ max: 30 }) }),
  reread,
  secrets: fc.array(secret, { minLength: 3, maxLength: 3 }),
});
type Scenario = typeof scenario extends fc.Arbitrary<infer T> ? T : never;

function feedRow(spec: SourceSpec, id: string, text: string, federal: string, extra: Record<string, unknown>): FeedRow {
  const field = spec.addressField as string;
  return { ...extra, [field]: text, FEDERALCLASSIFICATION: federal, [ROW_ID_PROPERTY]: id };
}

function build(s: Scenario): {
  spec: SourceSpec;
  row: FeedRow;
  matched: Matched;
} {
  const spec = s.cityDeclared ? specWithCity : specWithoutCity;
  const row = feedRow(spec, s.ownId, s.own.shown, 'Lead Status Unknown', {
    [CITY_FIELD]: s.cityValue,
    NOTE: s.secrets[0],
  });
  const kept = s.kept.map((k) =>
    feedRow(spec, k.id, k.sameText ? s.own.shown : k.text.shown, k.federal, {
      NOTE: s.secrets[1],
    }),
  );
  const candidates = [
    ...(s.drawnIsCandidate ? [{ rowId: s.ownId, verdict: s.drawnVerdict, addressText: s.secrets[2] as string }] : []),
    ...s.others
      .filter((o) => o.id !== s.ownId)
      .map((o) => ({ rowId: o.id, verdict: o.verdict, addressText: o.text.shown })),
  ];
  const matched: Matched = {
    state: 'matched',
    matchedAddress: `${s.own.canonical}, ${s.secrets[2]}`,
    kept,
    diagnostics: {
      candidateCount: s.extra.candidates,
      keptCount: s.extra.keptCount,
      unconfirmedCount: s.extra.unconfirmed,
      candidates,
    },
  };
  return { spec, row, matched };
}

function scriptReread(kind: Scenario['reread'], row: FeedRow): void {
  script.queryRowById.mockReset();
  if (kind === 'row') script.queryRowById.mockResolvedValue({ kind: 'row', row });
  else if (kind === 'throws') script.queryRowById.mockRejectedValue(new Error('read failed'));
  else if (kind === 'failed') script.queryRowById.mockResolvedValue({ kind: 'failed', reason: 'timeout' });
  else script.queryRowById.mockResolvedValue({ kind });
}

const FORM =
  /^wrong-record: route=(direct|confirmed|picked) candidates=(\d+) kept=(\d+) unconfirmed=(\d+) drawn-in-candidates=(yes|no) drawn-verdict=([a-z-]+) kept-with-drawn-address-text=(\d+) drawn-city-field=(present|blank|none) drawn-row-still-readable=(yes|no) class=(same|answer-more-severe|answer-less-severe)$/;

const upperTrim = (text: string): string => text.trim().toUpperCase();

beforeEach(() => {
  script.queryRowById.mockReset();
});

describe('Property 27: the wrong-record line comes from diagnostics and one bounded read, and holds no address', () => {
  /**
   * **Validates: Requirements 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8, 25.9, 25.10, 25.11, 25.12, 25.13, 25.15**
   */
  it('has the fixed form and each field is read from the Matched_Result and the drawn row', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const { spec, row, matched } = build(s);
        scriptReread(s.reread, row);

        const { line, drawnVerdict } = await buildWrongRecordLine(spec, row, s.ownId, matched, s.route, s.ownClass, {});

        const m = FORM.exec(line);
        expect(m).not.toBeNull();
        const [, route, candidates, kept, unconfirmed, inCandidates, verdict, sameText, cityField, readable] =
          m as RegExpExecArray;
        expect(route).toBe(s.route);
        expect(Number(candidates)).toBe(s.extra.candidates);
        expect(Number(kept)).toBe(s.extra.keptCount);
        expect(Number(unconfirmed)).toBe(s.extra.unconfirmed);

        const drawn = matched.diagnostics.candidates.find((c) => c.rowId === s.ownId);
        expect(inCandidates).toBe(drawn === undefined ? 'no' : 'yes');
        const expectedVerdict: DrawnVerdict = drawn === undefined ? 'not-a-candidate' : drawn.verdict;
        expect(verdict).toBe(expectedVerdict);
        expect(drawnVerdict).toBe(expectedVerdict);

        const ownText = upperTrim(row[spec.addressField as string] as string);
        const expectedSame = matched.kept.filter(
          (k) => upperTrim(k[spec.addressField as string] as string) === ownText,
        ).length;
        expect(Number(sameText)).toBe(expectedSame);

        const expectedCity = !s.cityDeclared
          ? 'none'
          : typeof s.cityValue === 'string' && s.cityValue.trim() !== ''
            ? 'present'
            : 'blank';
        expect(cityField).toBe(expectedCity);

        expect(readable).toBe(s.reread === 'row' ? 'yes' : 'no');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('reads the drawn row once by its own id, and a failed read gives no and does not throw', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const { spec, row, matched } = build(s);
        scriptReread(s.reread, row);

        const built = await buildWrongRecordLine(spec, row, s.ownId, matched, s.route, s.ownClass, {});

        expect(script.queryRowById).toHaveBeenCalledTimes(1);
        expect(script.queryRowById.mock.calls[0]?.[1]).toBe(s.ownId);
        if (s.reread !== 'row') expect(built.line).toContain('drawn-row-still-readable=no');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('sets class by comparing the answer built from the kept rows with the own class', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        fc.pre(s.kept.length > 0);
        const { spec, row, matched } = build(s);
        scriptReread(s.reread, row);

        const { line } = await buildWrongRecordLine(spec, row, s.ownId, matched, s.route, s.ownClass, {});

        const answerRank = Math.min(
          ...matched.kept.map((k) => SEVERITY_ORDER.indexOf(classifyRecord(k, spec).overall)),
        );
        const ownRank = SEVERITY_ORDER.indexOf(s.ownClass);
        const expected =
          answerRank === ownRank ? 'same' : answerRank < ownRank ? 'answer-more-severe' : 'answer-less-severe';
        expect(line.endsWith(` class=${expected}`)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('carries no address, no row id and no raw value, and the line is one line of fixed words', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const { spec, row, matched } = build(s);
        scriptReread(s.reread, row);

        const { line } = await buildWrongRecordLine(spec, row, s.ownId, matched, s.route, s.ownClass, {});

        expect(line.includes('\n')).toBe(false);
        expect(line.toUpperCase()).not.toContain(s.own.canonical);
        expect(line).not.toContain(s.ownId);
        for (const k of matched.kept) expect(line).not.toContain(String(k[ROW_ID_PROPERTY]));
        for (const c of matched.diagnostics.candidates) {
          expect(line).not.toContain(c.rowId);
          expect(line.toUpperCase()).not.toContain(c.addressText.trim().toUpperCase());
        }
        for (const secretValue of s.secrets) expect(line).not.toContain(secretValue);
        expect(line).not.toContain(matched.matchedAddress);
        expect(FORM.test(line)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
