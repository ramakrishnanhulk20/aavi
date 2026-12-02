// Unit tests for the census row module.
// Does not cover generated lines (see censusRow.property.test.ts), the database, or the push script.
import { describe, it, expect } from 'vitest';
import {
  CENSUS_TABLE,
  FIELDS_TABLE,
  dayRows,
  parseCensusLine,
  parseFieldsLine,
  parseStoredRow,
  rowValues,
  type CensusDayRow,
  type FieldsDayRow,
} from '../src/censusRow.js';
import { specs } from '../src/specs.js';

const NOW = Date.parse('2027-01-01T00:00:00.000Z');
const [SOURCE, OTHER] = [...specs.keys()] as [string, string];
const HASH = 'a'.repeat(64);

function success(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    source: SOURCE,
    takenAt: '2026-12-01T10:00:00.000Z',
    version: '0.3.0',
    basis: 'city class',
    total: 10,
    counts: { lead: 1, 'galvanized-requiring-replacement': 2, unknown: 3, 'non-lead': 4 },
    rawCounts: { Copper: 4, Lead: 1 },
    ...over,
  });
}

function failure(over: Record<string, unknown> = {}): string {
  return JSON.stringify({ source: SOURCE, takenAt: '2026-12-01T10:00:00.000Z', failure: 'feed-error', ...over });
}

function fieldsLine(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    source: SOURCE,
    takenAt: '2026-12-01T10:00:00.000Z',
    fields: [{ name: 'a', type: 'string' }, { name: 'b', type: 'number' }],
    hash: HASH,
    ...over,
  });
}

describe('parseCensusLine', () => {
  it('accepts a success line and drops rawCounts', () => {
    const row = parseCensusLine(success(), NOW);
    expect(row).toEqual({
      kind: 'census',
      source: SOURCE,
      day: '2026-12-01',
      takenAt: '2026-12-01T10:00:00.000Z',
      status: 'ok',
      version: '0.3.0',
      basis: 'city class',
      total: 10,
      counts: { lead: 1, 'galvanized-requiring-replacement': 2, unknown: 3, 'non-lead': 4 },
    });
    expect(row).not.toHaveProperty('rawCounts');
  });

  it('accepts the 0.1.0 shape with no basis and stores a null basis', () => {
    const line = JSON.parse(success({ version: '0.1.0' })) as Record<string, unknown>;
    delete line.basis;
    const row = parseCensusLine(JSON.stringify(line), NOW) as CensusDayRow;
    expect(row.status).toBe('ok');
    expect(row.basis).toBeNull();
    expect(row.version).toBe('0.1.0');
  });

  it('refuses a missing basis on any version after 0.1.0', () => {
    const line = JSON.parse(success()) as Record<string, unknown>;
    delete line.basis;
    expect(parseCensusLine(JSON.stringify(line), NOW)).toBe('bad-shape');
  });

  it('accepts a failure line with null measurements', () => {
    expect(parseCensusLine(failure({ failure: 'transport-limit' }), NOW)).toEqual({
      kind: 'census',
      source: SOURCE,
      day: '2026-12-01',
      takenAt: '2026-12-01T10:00:00.000Z',
      status: 'transport-limit',
      version: null,
      basis: null,
      total: null,
      counts: null,
    });
  });

  it('refuses with fixed codes that carry no line content', () => {
    expect(parseCensusLine(success({ source: 'nowhere' }), NOW)).toBe('unknown-source');
    expect(parseCensusLine(success({ total: 11 }), NOW)).toBe('bad-count');
    expect(parseCensusLine(success({ version: 'v3' }), NOW)).toBe('bad-version');
    expect(parseCensusLine(success({ basis: 'guess' }), NOW)).toBe('bad-basis');
    expect(parseCensusLine(success({ takenAt: '2020-01-01T00:00:00.000Z' }), NOW)).toBe('bad-time');
    expect(parseCensusLine(success({ extra: 1 }), NOW)).toBe('extra-key');
    expect(parseCensusLine(failure({ failure: 'made-up' }), NOW)).toBe('bad-shape');
    expect(parseCensusLine('not json', NOW)).toBe('bad-shape');
    expect(parseCensusLine('x'.repeat(500_001), NOW)).toBe('too-long');
  });
});

describe('parseFieldsLine', () => {
  it('accepts a success line with a count and hash', () => {
    expect(parseFieldsLine(fieldsLine(), NOW)).toEqual({
      kind: 'fields',
      source: SOURCE,
      day: '2026-12-01',
      takenAt: '2026-12-01T10:00:00.000Z',
      status: 'ok',
      fieldCount: 2,
      fieldsHash: HASH,
    });
  });

  it('accepts a field-list-failed line with null measurements', () => {
    expect(parseFieldsLine(failure({ failure: 'field-list-failed' }), NOW)).toEqual({
      kind: 'fields',
      source: SOURCE,
      day: '2026-12-01',
      takenAt: '2026-12-01T10:00:00.000Z',
      status: 'field-list-failed',
      fieldCount: null,
      fieldsHash: null,
    });
  });

  it('refuses a bad hash, an unknown failure and a census failure code', () => {
    expect(parseFieldsLine(fieldsLine({ hash: 'zz' }), NOW)).toBe('bad-hash');
    expect(parseFieldsLine(failure({ failure: 'feed-error' }), NOW)).toBe('bad-shape');
    expect(parseFieldsLine(fieldsLine({ fields: [{ name: 'a' }] }), NOW)).toBe('bad-shape');
  });
});

describe('dayRows', () => {
  it('keeps the earliest success per source and UTC day', () => {
    const lines = [
      success({ takenAt: '2026-12-01T20:00:00.000Z', total: 10 }),
      success({ takenAt: '2026-12-01T05:00:00.000Z', total: 10 }),
      success({ takenAt: '2026-12-02T01:00:00.000Z', total: 10 }),
    ];
    const { census } = dayRows(lines, NOW);
    expect(census.map((r) => [r.day, r.takenAt])).toEqual([
      ['2026-12-01', '2026-12-01T05:00:00.000Z'],
      ['2026-12-02', '2026-12-02T01:00:00.000Z'],
    ]);
  });

  it('keeps the earliest failure when a day has no success', () => {
    const { census } = dayRows(
      [
        failure({ takenAt: '2026-12-01T09:00:00.000Z', failure: 'bad-json' }),
        failure({ takenAt: '2026-12-01T03:00:00.000Z', failure: 'feed-error' }),
      ],
      NOW,
    );
    expect(census).toHaveLength(1);
    expect(census[0]?.status).toBe('feed-error');
  });

  it('prefers a success over an earlier failure on the same day', () => {
    const { census } = dayRows(
      [failure({ takenAt: '2026-12-01T01:00:00.000Z' }), success({ takenAt: '2026-12-01T08:00:00.000Z' })],
      NOW,
    );
    expect(census).toHaveLength(1);
    expect(census[0]?.status).toBe('ok');
  });

  it('keeps sources apart, splits census from fields, and skips bad lines', () => {
    const { census, fields } = dayRows(
      [success(), success({ source: OTHER }), fieldsLine(), 'garbage', success({ total: 99 })],
      NOW,
    );
    expect(census.map((r) => r.source).sort()).toEqual([SOURCE, OTHER].sort());
    expect(fields).toHaveLength(1);
  });
});

describe('table shape and rowValues', () => {
  it('fixes the column order of both tables', () => {
    expect(CENSUS_TABLE.name).toBe('census_days');
    expect([...CENSUS_TABLE.columns]).toEqual([
      'source',
      'day',
      'taken_at',
      'status',
      'version',
      'basis',
      'total',
      'lead',
      'grr',
      'unknown',
      'non_lead',
    ]);
    expect(FIELDS_TABLE.name).toBe('field_days');
    expect([...FIELDS_TABLE.columns]).toEqual(['source', 'day', 'taken_at', 'status', 'field_count', 'fields_hash']);
  });

  it('returns census values in column order', () => {
    const row = parseCensusLine(success(), NOW) as CensusDayRow;
    const values = rowValues(row);
    expect(values).toEqual([SOURCE, '2026-12-01', '2026-12-01T10:00:00.000Z', 'ok', '0.3.0', 'city class', 10, 1, 2, 3, 4]);
    expect(values).toHaveLength(CENSUS_TABLE.columns.length);
  });

  it('returns nulls for a failed census row', () => {
    const row = parseCensusLine(failure(), NOW) as CensusDayRow;
    expect(rowValues(row)).toEqual([
      SOURCE, '2026-12-01', '2026-12-01T10:00:00.000Z', 'feed-error', null, null, null, null, null, null, null,
    ]);
  });

  it('returns fields values in column order', () => {
    const row = parseFieldsLine(fieldsLine(), NOW) as FieldsDayRow;
    const values = rowValues(row);
    expect(values).toEqual([SOURCE, '2026-12-01', '2026-12-01T10:00:00.000Z', 'ok', 2, HASH]);
    expect(values).toHaveLength(FIELDS_TABLE.columns.length);
  });
});

// Fix 13 (C48): the day rule. A row dated after today in UTC is refused, even inside the 10 minute slack.
describe('day rule', () => {
  const LATE = Date.parse('2026-12-01T23:55:00.000Z');
  const TOMORROW = '2026-12-02T00:03:00.000Z';

  it('refuses a census line dated tomorrow, even less than 10 minutes ahead', () => {
    expect(parseCensusLine(success({ takenAt: TOMORROW }), LATE)).toBe('bad-time');
    expect(parseCensusLine(failure({ takenAt: TOMORROW }), LATE)).toBe('bad-time');
  });

  it('refuses a fields line dated tomorrow', () => {
    expect(parseFieldsLine(fieldsLine({ takenAt: TOMORROW }), LATE)).toBe('bad-time');
  });

  it('refuses a stored row dated tomorrow', () => {
    const row = {
      source: SOURCE,
      day: '2026-12-02',
      taken_at: TOMORROW,
      status: 'feed-error',
      version: null,
      basis: null,
      total: null,
      lead: null,
      grr: null,
      unknown: null,
      non_lead: null,
    };
    expect(parseStoredRow(row, LATE)).toBe('bad-time');
  });

  it('accepts a line dated today, at the end of the UTC day', () => {
    const row = parseCensusLine(success({ takenAt: '2026-12-01T23:59:59.000Z' }), LATE);
    expect(typeof row).toBe('object');
  });

  it('accepts a line dated today and refuses one before the first census', () => {
    expect(typeof parseCensusLine(success({ takenAt: '2026-12-01T10:00:00.000Z' }), LATE)).toBe('object');
    expect(parseCensusLine(success({ takenAt: '2026-11-16T23:59:59.000Z' }), LATE)).toBe('bad-time');
  });
});
