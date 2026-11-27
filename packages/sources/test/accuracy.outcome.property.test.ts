// Does not cover the Visitor_Pick (Choices) path, the near-miss counts, the report text, the verdict rule alone,
// the file writing, or any real network call: the Feed draw, the matcher and the Geocoder are scripted.
// The classifier, the answer builder, the row check and runAccuracy itself are the real code.
// Rows come from the recorded Detroit fixture, so no home address is written in this file.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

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
import { classifyRecord, SEVERITY_ORDER } from '../src/classify.js';
import { rowAddress } from '../src/address.js';
import { ROW_ID_PROPERTY, rowIdOf, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import type { Class, GeocoderMatch, NonAnswerState } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const spec = detroitSpec;
const recorded: GeocoderMatch = fixture('geocode-2-woodward.json').result.addressMatches[0];
const recordedRow: Record<string, unknown> = fixture('feed-candidates-2-woodward.json').features[0].attributes;

const DRAWN_ID = '719';
const CLASS_VALUES = [undefined, 'Lead', 'Non-Lead'] as const;

function makeRow(id: string, value: (typeof CLASS_VALUES)[number]): FeedRow {
  const fields = value === undefined ? {} : { FEDERALCLASSIFICATION: value };
  return { ...recordedRow, ...fields, [ROW_ID_PROPERTY]: id };
}

const classValue = fc.constantFrom(...CLASS_VALUES);
const keptEntry = fc.record({ isDrawn: fc.boolean(), value: classValue });

type Scenario =
  | { kind: 'unresolved-draw' }
  | { kind: 'no-row-id'; own: (typeof CLASS_VALUES)[number] }
  | { kind: 'confirm-unpicked'; own: (typeof CLASS_VALUES)[number] }
  | { kind: 'non-answer'; own: (typeof CLASS_VALUES)[number]; state: NonAnswerState }
  | { kind: 'matched'; own: (typeof CLASS_VALUES)[number]; kept: { isDrawn: boolean; value: (typeof CLASS_VALUES)[number] }[] };

const direct = NON_ANSWER_STATES.filter((s) => s !== 'more-than-one-address' && s !== 'confirm-address');

const scenario: fc.Arbitrary<Scenario> = fc.oneof(
  fc.constant<Scenario>({ kind: 'unresolved-draw' }),
  classValue.map<Scenario>((own) => ({ kind: 'no-row-id', own })),
  classValue.map<Scenario>((own) => ({ kind: 'confirm-unpicked', own })),
  fc.record({ own: classValue, state: fc.constantFrom(...direct) }).map<Scenario>((s) => ({ kind: 'non-answer', ...s })),
  fc
    .record({ own: classValue, kept: fc.array(keptEntry, { minLength: 1, maxLength: 5 }) })
    .map<Scenario>((s) => ({ kind: 'matched', ...s })),
);

const lines: string[] = [];

const diagnosticsOf = (kept: FeedRow[]) => ({
  candidateCount: kept.length,
  keptCount: kept.length,
  unconfirmedCount: 0,
  candidates: kept.map((row) => ({ rowId: rowIdOf(row) ?? '', verdict: 'keep', addressText: rowAddress(spec, row) ?? '' })),
});

async function play(s: Scenario) {
  lines.length = 0;
  script.queryRowById.mockReset();
  script.geocode.mockReset();
  script.geocode.mockResolvedValue({ ok: true, matches: [] });
  script.matchAddress.mockReset();
  script.querySampleSpace.mockReset();
  script.queryRowAt.mockReset();
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 1, first: 0 });
  script.queryRowById.mockResolvedValue({ kind: 'row', row: makeRow(DRAWN_ID, 'Lead') });
  // Any later matcher call, such as a near-miss form, finds nothing.
  script.matchAddress.mockResolvedValue({ state: 'address-not-found' });

  let drawnRow: FeedRow | null = null;
  if (s.kind === 'unresolved-draw') {
    script.queryRowAt.mockResolvedValue({ kind: 'unresolved' });
  } else if (s.kind === 'no-row-id') {
    const { [ROW_ID_PROPERTY]: _id, ...noId } = makeRow(DRAWN_ID, s.own) as Record<string, unknown>;
    script.queryRowAt.mockResolvedValue({ kind: 'row', row: noId });
  } else {
    drawnRow = makeRow(DRAWN_ID, s.own);
    script.queryRowAt.mockResolvedValue({ kind: 'row', row: drawnRow });
    if (s.kind === 'confirm-unpicked') {
      // The Geocoder finds nothing for the one line, so the visitor cannot confirm it.
      script.matchAddress.mockResolvedValueOnce({ state: 'confirm-address', choices: [recorded.matchedAddress] });
    } else if (s.kind === 'non-answer') {
      script.matchAddress.mockResolvedValueOnce({ state: s.state });
    } else {
      const kept = s.kept.map((k, i) => makeRow(k.isDrawn ? DRAWN_ID : String(900001 + i), k.value));
      script.matchAddress.mockResolvedValueOnce({ state: 'matched', matchedAddress: recorded.matchedAddress,
        kept,
        diagnostics: diagnosticsOf(kept),
      });
    }
  }
  return runAccuracy(spec, 1, { randomInt: () => 0 }, undefined, (l) => lines.push(l));
}

const overallOf = (value: (typeof CLASS_VALUES)[number]): Class => classifyRecord(makeRow('1', value), spec).overall;
const rank = (c: Class) => SEVERITY_ORDER.indexOf(c);

// **Validates: Requirements 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.11**
describe('Property 10: every drawn row lands in exactly one Outcome', () => {
  it('counts one Outcome per row, and compares classes only for Same_Record', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const counts = await play(s);
        const nonAnswers = NON_ANSWER_STATES.reduce((sum, state) => sum + counts.nonAnswerCounts[state], 0);

        expect(counts.drawn).toBe(1);
        expect(lines).toHaveLength(counts.wrongRecord);
        expect(
          counts.unresolved + counts.sameRecord + counts.wrongRecord + nonAnswers + counts.visitorCouldNotPick,
        ).toBe(1);
        expect(counts.answered).toBe(counts.sameRecord + counts.wrongRecord);
        expect(counts.classSame + counts.classMoreSevere + counts.classLessSevere).toBe(counts.sameRecord);
        expect(counts.classMoreSevereMultiRecord).toBeLessThanOrEqual(counts.classMoreSevere);

        if (s.kind === 'unresolved-draw' || s.kind === 'no-row-id') {
          expect(counts.unresolved).toBe(1);
          expect(script.matchAddress).not.toHaveBeenCalled();
        } else if (s.kind === 'confirm-unpicked') {
          expect(counts.startedAsConfirmAddress).toBe(1);
          expect(counts.visitorCouldNotPick).toBe(1);
          expect(counts.classSame + counts.classMoreSevere + counts.classLessSevere).toBe(0);
        } else if (s.kind === 'non-answer') {
          expect(counts.nonAnswerCounts[s.state]).toBe(1);
          expect(counts.classSame + counts.classMoreSevere + counts.classLessSevere).toBe(0);
        } else if (!s.kept.some((k) => k.isDrawn)) {
          expect(counts.wrongRecord).toBe(1);
          expect(lines).toHaveLength(1);
          expect(lines[0]).toMatch(/^wrong-record: /);
          expect(counts.classSame + counts.classMoreSevere + counts.classLessSevere).toBe(0);
        } else {
          expect(counts.sameRecord).toBe(1);
          const answer = s.kept
            .map((k) => overallOf(k.value))
            .reduce((worst, c) => (rank(c) < rank(worst) ? c : worst));
          const own = overallOf(s.own);
          const expected = rank(answer) === rank(own) ? 'same' : rank(answer) < rank(own) ? 'more' : 'less';
          expect(counts.classSame).toBe(expected === 'same' ? 1 : 0);
          expect(counts.classMoreSevere).toBe(expected === 'more' ? 1 : 0);
          expect(counts.classLessSevere).toBe(expected === 'less' ? 1 : 0);
          expect(counts.classMoreSevereMultiRecord).toBe(expected === 'more' && s.kept.length > 1 ? 1 : 0);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
