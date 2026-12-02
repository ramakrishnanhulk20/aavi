// Does not cover: lines that are well formed (see the unit tests), the day-row merge in dayRows, or the SQL that reads and writes rows.
// Feature: public-routes, Property 4: The census line parser accepts only well-formed lines
// Validates: Requirements 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 13.2, 29.4
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseCensusLine, parseFieldsLine, parseStoredRow, type RowReason } from '../src/censusRow.js';
import { SEVERITY_ORDER } from '../src/classify.js';
import { specs } from '../src/specs.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const NOW = Date.parse('2027-01-01T00:00:00.000Z');
const EARLIEST = Date.parse('2026-11-17T00:00:00.000Z');
const SOURCE = [...specs.keys()][0] as string;
const REASONS: readonly RowReason[] = [
  'unknown-source',
  'bad-count',
  'bad-version',
  'bad-basis',
  'bad-time',
  'bad-hash',
  'bad-shape',
  'too-long',
  'extra-key',
];
const GOOD_STAMP = '2026-12-01T10:00:00.000Z';
const COLUMNS = ['lead', 'grr', 'unknown', 'non_lead'];

// A marker that must never come back inside a refusal.
const marker = fc.stringMatching(/^[a-z]{12}$/);
const counts = fc.array(fc.nat({ max: 1000 }), { minLength: 4, maxLength: 4 });
const hex64 = fc.stringMatching(/^[0-9a-f]{64}$/);
const offsetMs = fc.integer({ min: 1, max: 90 * 24 * 3600 * 1000 });

function censusLine(over: Record<string, unknown>, c: number[]): string {
  const total = c.reduce((a, b) => a + b, 0);
  const countBag = Object.fromEntries(SEVERITY_ORDER.map((k, i) => [k, c[i]]));
  return JSON.stringify({
    source: SOURCE,
    takenAt: GOOD_STAMP,
    version: '1.2.3',
    basis: 'city class',
    total,
    counts: countBag,
    rawCounts: {},
    ...over,
  });
}

function fieldsLine(over: Record<string, unknown>, hash: string): string {
  return JSON.stringify({
    source: SOURCE,
    takenAt: GOOD_STAMP,
    fields: [{ name: 'a', type: 'string' }],
    hash,
    ...over,
  });
}

function storedCensus(over: Record<string, unknown>, c: number[]): Record<string, unknown> {
  return {
    source: SOURCE,
    day: '2026-12-01',
    taken_at: GOOD_STAMP,
    status: 'ok',
    version: '1.2.3',
    basis: 'city class',
    total: c.reduce((a, b) => a + b, 0),
    ...Object.fromEntries(COLUMNS.map((k, i) => [k, c[i]])),
    ...over,
  };
}

function storedFields(over: Record<string, unknown>, hash: string): Record<string, unknown> {
  return {
    source: SOURCE,
    day: '2026-12-01',
    taken_at: GOOD_STAMP,
    status: 'ok',
    field_count: 1,
    fields_hash: hash,
    ...over,
  };
}

function withKey(line: string, key: string): string {
  return `${line.slice(0, -1)},${JSON.stringify(key)}:1}`;
}

function refused(result: unknown, expected: RowReason, secret: string): void {
  expect(result).toBe(expected);
  expect(REASONS).toContain(result);
  expect(String(result)).not.toContain(secret);
}

const unregistered = marker.filter((s) => !specs.has(s));
const badVersion = fc
  .oneof(fc.stringMatching(/^[0-9]+\.[0-9]+$/), fc.stringMatching(/^v[0-9]+\.[0-9]+\.[0-9]+$/), fc.string({ maxLength: 12 }))
  .filter((s) => !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(s));
const badBasis = fc.string({ maxLength: 20 }).filter((s) => s !== 'city class' && s !== 'combined sides');
const badStamp = fc.oneof(
  offsetMs.map((d) => new Date(EARLIEST - d).toISOString()),
  fc.integer({ min: 10 * 60 * 1000 + 1000, max: 90 * 24 * 3600 * 1000 }).map((d) => new Date(NOW + d).toISOString()),
);
const badHash = fc
  .oneof(
    fc.stringMatching(/^[0-9a-f]{1,63}$/),
    fc.stringMatching(/^[0-9a-f]{65,80}$/),
    fc.stringMatching(/^[0-9A-F]{64}$/).filter((s) => /[A-F]/.test(s)),
    fc.stringMatching(/^[g-z]{64}$/),
  );
const extraKey = marker;

describe('census line parser refuses a line that breaks one rule', () => {
  it('unregistered source', () => {
    fc.assert(
      fc.property(unregistered, counts, hex64, (name, c, h) => {
        refused(parseCensusLine(censusLine({ source: name }, c), NOW), 'unknown-source', name);
        refused(parseFieldsLine(fieldsLine({ source: name }, h), NOW), 'unknown-source', name);
        refused(parseStoredRow(storedCensus({ source: name }, c), NOW), 'unknown-source', name);
        refused(parseStoredRow(storedFields({ source: name }, h), NOW), 'unknown-source', name);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('counts that do not sum to the total, or are not whole numbers', () => {
    fc.assert(
      fc.property(counts, fc.integer({ min: 1, max: 50 }), marker, (c, delta, m) => {
        const total = c.reduce((a, b) => a + b, 0) + delta;
        refused(parseCensusLine(censusLine({ total }, c), NOW), 'bad-count', m);
        refused(parseStoredRow(storedCensus({ total }, c), NOW), 'bad-count', m);
        for (const bad of [-1, 0.5, '3', null]) {
          const bag = Object.fromEntries(SEVERITY_ORDER.map((k, i) => [k, i === 0 ? bad : c[i]]));
          refused(parseCensusLine(censusLine({ counts: bag }, c), NOW), 'bad-count', m);
        }
        // A driver may return a whole number as text, so '3' is a valid stored count.
        for (const bad of [-1, 0.5, 'x', null, '01']) {
          refused(parseStoredRow(storedCensus({ lead: bad }, c), NOW), 'bad-count', m);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('bad version', () => {
    fc.assert(
      fc.property(badVersion, counts, (v, c) => {
        refused(parseCensusLine(censusLine({ version: v }, c), NOW), 'bad-version', v + 'x');
        refused(parseStoredRow(storedCensus({ version: v }, c), NOW), 'bad-version', v + 'x');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('bad basis', () => {
    fc.assert(
      fc.property(badBasis, counts, (b, c) => {
        refused(parseCensusLine(censusLine({ basis: b }, c), NOW), 'bad-basis', b + 'x');
        refused(parseStoredRow(storedCensus({ basis: b }, c), NOW), 'bad-basis', b + 'x');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('takenAt out of range', () => {
    fc.assert(
      fc.property(badStamp, counts, hex64, marker, (stamp, c, h, m) => {
        refused(parseCensusLine(censusLine({ takenAt: stamp }, c), NOW), 'bad-time', m);
        refused(parseFieldsLine(fieldsLine({ takenAt: stamp }, h), NOW), 'bad-time', m);
        const day = stamp.slice(0, 10);
        refused(parseStoredRow(storedCensus({ taken_at: stamp, day }, c), NOW), 'bad-time', m);
        refused(parseStoredRow(storedFields({ taken_at: stamp, day }, h), NOW), 'bad-time', m);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('bad hash', () => {
    fc.assert(
      fc.property(badHash, (h) => {
        // Short hashes can appear inside the fixed code by chance, so only long ones are checked for leaks.
        const secret = h.length >= 8 ? h : 'no-secret-to-find';
        refused(parseFieldsLine(fieldsLine({}, h), NOW), 'bad-hash', secret);
        refused(parseStoredRow(storedFields({ fields_hash: h }, h), NOW), 'bad-hash', secret);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('any key beyond those listed, including __proto__', () => {
    fc.assert(
      fc.property(fc.oneof(extraKey, fc.constant('__proto__')), counts, hex64, (key, c, h) => {
        refused(parseCensusLine(withKey(censusLine({}, c), key), NOW), 'extra-key', key);
        refused(parseFieldsLine(withKey(fieldsLine({}, h), key), NOW), 'extra-key', key);
        const failure = JSON.stringify({ source: SOURCE, takenAt: GOOD_STAMP, failure: 'feed-error' });
        refused(parseCensusLine(withKey(failure, key), NOW), 'extra-key', key);
        refused(parseStoredRow({ ...storedCensus({}, c), [key]: 1 }, NOW), 'extra-key', key);
        refused(parseStoredRow({ ...storedFields({}, h), [key]: 1 }, NOW), 'extra-key', key);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('oversized line', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1000 }), counts, hex64, marker, (extra, c, h, m) => {
        const pad = (line: string) => line + ' '.repeat(500_000 - line.length + extra);
        refused(parseCensusLine(pad(censusLine({}, c)), NOW), 'too-long', m);
        refused(parseFieldsLine(pad(fieldsLine({}, h)), NOW), 'too-long', m);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('text that is not a JSON object', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (text) => {
        fc.pre(!text.trim().startsWith('{'));
        for (const result of [parseCensusLine(text, NOW), parseFieldsLine(text, NOW)]) {
          expect(typeof result).toBe('string');
          expect(REASONS).toContain(result);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// Fix 13 (C48): a line is in window only when it is not before the first census, not more than
// 10 minutes ahead, and not on a UTC day after today.
// Validates: Requirements 13.1, 13.4, 13.8
describe('day rule', () => {
  const nowMs = fc.integer({ min: EARLIEST + 24 * 3600 * 1000, max: Date.parse('2035-01-01T00:00:00.000Z') });
  const shift = fc.integer({ min: -3 * 24 * 3600 * 1000, max: 3 * 24 * 3600 * 1000 });

  it('accepts exactly the stamps in window and not dated after today in UTC', () => {
    fc.assert(
      fc.property(nowMs, shift, counts, hex64, (now, d, c, h) => {
        const ms = now + d;
        const stamp = new Date(ms).toISOString();
        const expected =
          ms >= EARLIEST &&
          ms <= now + 10 * 60 * 1000 &&
          new Date(ms).toISOString().slice(0, 10) <= new Date(now).toISOString().slice(0, 10);
        const results = [
          parseCensusLine(censusLine({ takenAt: stamp }, c), now),
          parseFieldsLine(fieldsLine({ takenAt: stamp }, h), now),
        ];
        for (const r of results) {
          if (expected) expect(typeof r).toBe('object');
          else expect(r).toBe('bad-time');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('refuses every stamp on tomorrow, UTC, from the first millisecond', () => {
    fc.assert(
      fc.property(nowMs, fc.integer({ min: 0, max: 9 * 60 * 1000 }), counts, (now, within, c) => {
        const midnight = Math.floor(now / 86_400_000) * 86_400_000 + 86_400_000;
        // Put the clock just before midnight so the stamp is inside the 10 minute slack.
        const clock = midnight - 1000;
        const stamp = new Date(midnight + within).toISOString();
        expect(parseCensusLine(censusLine({ takenAt: stamp }, c), clock)).toBe('bad-time');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
