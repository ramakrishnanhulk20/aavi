// Covers when shapeCities lists a day in fieldsChangedOn: only when the day and the last earlier good day
// were counted by the same engine version. It does not cover the route, the database read, or how the
// version is written by the Crew App.
import { describe, expect, it } from 'vitest';
import { CENSUS_TABLE, FIELDS_TABLE } from '@aavi/sources';
import { shapeCities } from '../src/cities';

const NOW = Date.parse('2027-03-01T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);

function zip(columns: readonly string[], values: readonly unknown[]): Record<string, unknown> {
  return Object.fromEntries(columns.map((c, i) => [c, values[i]]));
}

function at(daysAgo: number): string {
  return new Date(NOW - daysAgo * DAY_MS).toISOString();
}

function dayAt(daysAgo: number): string {
  return at(daysAgo).slice(0, 10);
}

function census(daysAgo: number, version: string): Record<string, unknown> {
  return zip(CENSUS_TABLE.columns, ['dc', dayAt(daysAgo), at(daysAgo), 'ok', version, 'city class', 10, 1, 2, 3, 4]);
}

function fields(daysAgo: number, hash: string): Record<string, unknown> {
  return zip(FIELDS_TABLE.columns, ['dc', dayAt(daysAgo), at(daysAgo), 'ok', 12, hash]);
}

function failedFields(daysAgo: number): Record<string, unknown> {
  return zip(FIELDS_TABLE.columns, ['dc', dayAt(daysAgo), at(daysAgo), 'field-list-failed', null, null]);
}

function changed(rows: readonly unknown[]): readonly string[] {
  const dc = shapeCities(rows, NOW).body.cities.find((c) => c.key === 'dc');
  if (!dc) throw new Error('no entry for dc');
  return dc.fieldsChangedOn;
}

describe('fieldsChangedOn and the engine version', () => {
  it('flags the second day when the hashes differ and both days have the same version', () => {
    const rows = [census(3, '0.11.2'), census(2, '0.11.2'), fields(3, HASH_A), fields(2, HASH_B)];
    expect(changed(rows)).toEqual([dayAt(2)]);
  });

  it('does not flag a day whose version differs from the day before it', () => {
    const rows = [census(3, '0.10.0'), census(2, '0.11.2'), fields(3, HASH_A), fields(2, HASH_B)];
    expect(changed(rows)).toEqual([]);
  });

  it('flags a real change after a version change, comparing inside the new version', () => {
    const rows = [
      census(5, '0.10.0'),
      census(4, '0.10.0'),
      census(3, '0.11.2'),
      census(2, '0.11.2'),
      census(1, '0.11.2'),
      fields(5, HASH_A),
      fields(4, HASH_A),
      fields(3, HASH_B),
      fields(2, HASH_B),
      fields(1, HASH_C),
    ];
    expect(changed(rows)).toEqual([dayAt(1)]);
  });

  it('still flags when a failed day sits between two same-version days with different hashes', () => {
    const rows = [
      census(4, '0.11.2'),
      census(3, '0.11.2'),
      census(2, '0.11.2'),
      fields(4, HASH_A),
      failedFields(3),
      fields(2, HASH_B),
    ];
    expect(changed(rows)).toEqual([dayAt(2)]);
  });

  it('does not flag a day that has no census row', () => {
    const rows = [census(3, '0.11.2'), fields(3, HASH_A), fields(2, HASH_B)];
    expect(changed(rows)).toEqual([]);
  });

  it('does not flag when the earlier day has no census row', () => {
    const rows = [census(2, '0.11.2'), fields(3, HASH_A), fields(2, HASH_B)];
    expect(changed(rows)).toEqual([]);
  });

  it('does not flag a day counted by a failed census with no version', () => {
    const failedCensus = zip(CENSUS_TABLE.columns, ['dc', dayAt(2), at(2), 'feed-error', null, null, null, null, null, null, null]);
    const rows = [census(3, '0.11.2'), failedCensus, fields(3, HASH_A), fields(2, HASH_B)];
    expect(changed(rows)).toEqual([]);
  });
});
