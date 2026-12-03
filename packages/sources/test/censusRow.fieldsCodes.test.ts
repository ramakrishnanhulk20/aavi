// Does not cover generated lines (see censusRow.fieldsCodes.property.test.ts), the census lines, or the push script.
// Requirements 1.16, 1.17: a field entry may carry `codes`, the sorted coded values of an ArcGIS domain.
import { describe, expect, it } from 'vitest';
import { FIELDS_TABLE, parseFieldsLine, parseStoredRow, rowValues, type FieldsDayRow } from '../src/censusRow.js';
import { MAX_FIELD_COUNT } from '../src/feed.js';
import { specs } from '../src/specs.js';

const NOW = Date.parse('2027-01-01T00:00:00.000Z');
const SOURCE = [...specs.keys()][0] as string;
const HASH = 'b'.repeat(64);

// Codes follow the rules for names: no length cap on one string, only MAX_FIELD_COUNT entries per
// array and the 500,000 character cap on the whole line. These two sizes sit either side of that line cap.
const LONG_CODE = 100_000;
const LINE_CAP = 500_000;

function line(fields: unknown): string {
  return JSON.stringify({ source: SOURCE, takenAt: '2026-12-01T10:00:00.000Z', fields, hash: HASH });
}

function pair(code: string, label = ''): { code: string; label: string } {
  return { code, label };
}

function withCodes(codes: unknown): string {
  return line([
    { name: 'MATERIAL', type: 'esriFieldTypeString', codes },
    { name: 'OBJECTID', type: 'esriFieldTypeOID' },
  ]);
}

describe('parseFieldsLine codes', () => {
  it('accepts a field entry with a sorted array of code and label pairs', () => {
    const row = parseFieldsLine(withCodes([pair('COPPER'), pair('LEAD'), pair('UNKNOWN')]), NOW) as FieldsDayRow;
    expect(row.status).toBe('ok');
    expect(row.fieldCount).toBe(2);
    expect(row.fieldsHash).toBe(HASH);
  });

  it('accepts an empty codes array', () => {
    expect((parseFieldsLine(withCodes([]), NOW) as FieldsDayRow).status).toBe('ok');
  });

  it.each([
    ['null', null],
    ['a number', 3],
    ['a string', 'LEAD'],
    ['an array of plain strings, the old shape', ['LEAD', 'COPPER']],
    ['an array holding a number', [pair('LEAD'), 2]],
    ['an array holding null', [pair('LEAD'), null]],
    ['an array holding an array', [[['LEAD', 'Lead']]]],
    ['an object', { 0: 'LEAD' }],
    ['a pair with no label', [{ code: 'LEAD' }]],
    ['a pair with no code', [{ label: 'Lead' }]],
    ['a pair with a numeric code', [{ code: 1, label: 'Lead' }]],
    ['a pair with a numeric label', [{ code: 'LEAD', label: 1 }]],
    ['a pair with a null label', [{ code: 'LEAD', label: null }]],
    ['a pair with a third key', [{ code: 'LEAD', label: 'Lead', extra: 'x' }]],
  ])('refuses codes that are %s', (_label, codes) => {
    expect(parseFieldsLine(withCodes(codes), NOW)).toBe('bad-shape');
  });

  it('accepts a codes array at the count cap and refuses one over it', () => {
    const atCap = Array.from({ length: MAX_FIELD_COUNT }, (_, i) => pair(`c${i}`));
    expect((parseFieldsLine(withCodes(atCap), NOW) as FieldsDayRow).status).toBe('ok');
    expect(typeof parseFieldsLine(withCodes([...atCap, pair('extra')]), NOW)).toBe('string');
  });

  it('accepts a long code string while the whole line stays under the line cap', () => {
    const text = withCodes([pair('x'.repeat(LONG_CODE))]);
    expect(text.length).toBeLessThan(LINE_CAP);
    expect((parseFieldsLine(text, NOW) as FieldsDayRow).status).toBe('ok');
  });

  it('refuses a line over the line cap as too-long', () => {
    const text = withCodes([pair('x'.repeat(LINE_CAP))]);
    expect(text.length).toBeGreaterThan(LINE_CAP);
    expect(parseFieldsLine(text, NOW)).toBe('too-long');
  });

  it('stores the same row with or without codes', () => {
    const plain = parseFieldsLine(line([{ name: 'MATERIAL', type: 'esriFieldTypeString' }]), NOW);
    const coded = parseFieldsLine(line([{ name: 'MATERIAL', type: 'esriFieldTypeString', codes: [pair('LEAD', 'Lead')] }]), NOW);
    expect(coded).toEqual(plain);
    expect(coded).toEqual({
      kind: 'fields',
      source: SOURCE,
      day: '2026-12-01',
      takenAt: '2026-12-01T10:00:00.000Z',
      status: 'ok',
      fieldCount: 1,
      fieldsHash: HASH,
    });
    expect(JSON.stringify(coded)).not.toContain('LEAD');
    expect(FIELDS_TABLE.columns).toEqual(['source', 'day', 'taken_at', 'status', 'field_count', 'fields_hash']);
    expect(rowValues(coded as FieldsDayRow)).toHaveLength(FIELDS_TABLE.columns.length);
  });

  it('refuses a stored row that carries codes', () => {
    const stored = {
      source: SOURCE,
      day: '2026-12-01',
      taken_at: '2026-12-01T10:00:00.000Z',
      status: 'ok',
      field_count: 1,
      fields_hash: HASH,
      codes: ['LEAD'],
    };
    expect(parseStoredRow(stored, NOW)).toBe('extra-key');
  });

  it.each(['alias', 'domain', 'Codes', 'length'])('still refuses the unknown key %s on a field entry', (key) => {
    expect(typeof parseFieldsLine(line([{ name: 'a', type: 'string', [key]: 'x' }]), NOW)).toBe('string');
    expect(typeof parseFieldsLine(line([{ name: 'a', type: 'string', codes: [pair('x')], [key]: 'x' }]), NOW)).toBe('string');
  });
});
