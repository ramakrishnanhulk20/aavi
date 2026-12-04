// Covers shapeCities on rows built in the stored column shape. It does not cover the
// route, the database read, caching, or how the log line for a flagged source is written.
import { describe, expect, it } from 'vitest';
import { CENSUS_TABLE, FIELDS_TABLE, SEVERITY_ORDER, specs } from '@aavi/sources';
import { MAX_DAYS, STALE_AFTER_MS, shapeCities } from '../src/cities';

const NOW = Date.parse('2027-03-01T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR;
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

function zip(columns: readonly string[], values: readonly unknown[]): Record<string, unknown> {
  return Object.fromEntries(columns.map((c, i) => [c, values[i]]));
}

function censusRow(source: string, takenAt: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
  const counts = [1, 2, 3, 4];
  const row = zip(CENSUS_TABLE.columns, [
    source,
    takenAt.slice(0, 10),
    takenAt,
    'ok',
    '0.3.0',
    'city class',
    counts.reduce((a, b) => a + b, 0),
    ...counts,
  ]);
  return { ...row, ...patch };
}

// A failure line carries no version, so the stored row has none either (parseCensusLine in @aavi/sources).
function failedCensusRow(source: string, takenAt: string): Record<string, unknown> {
  return censusRow(source, takenAt, {
    status: 'feed-error',
    version: null,
    total: null,
    ...Object.fromEntries(CENSUS_TABLE.columns.slice(7).map((c) => [c, null])),
  });
}

function fieldsRow(source: string, takenAt: string, hash: string): Record<string, unknown> {
  return zip(FIELDS_TABLE.columns, [source, takenAt.slice(0, 10), takenAt, 'ok', 12, hash]);
}

function at(offsetMs: number): string {
  return new Date(NOW - offsetMs).toISOString();
}

function entry(result: ReturnType<typeof shapeCities>, key: string) {
  const found = result.body.cities.find((c) => c.key === key);
  if (!found) throw new Error(`no entry for ${key}`);
  return found;
}

describe('shapeCities', () => {
  it('returns one entry per spec in spec order, with exact keys', () => {
    const result = shapeCities([], NOW);
    expect(Object.keys(result)).toEqual(['body', 'flagged']);
    expect(Object.keys(result.body)).toEqual(['cities']);
    const orders = result.body.cities.map((c) => specs.get(c.key)?.order);
    expect(orders).toEqual([...orders].sort((a, b) => (a as number) - (b as number)));
    expect(result.body.cities).toHaveLength(specs.size);
    for (const city of result.body.cities) {
      expect(Object.keys(city)).toEqual([
        'key',
        'name',
        'publisherPage',
        'city',
        'state',
        'status',
        'takenAt',
        'stale',
        'days',
        'fieldsChangedOn',
        'countDrops',
      ]);
      expect(city.publisherPage).toBe(new URL(specs.get(city.key)!.publisherPage).href);
    }
  });

  it('gives a city with no rows a null status, a stale flag and no days', () => {
    const dc = entry(shapeCities([], NOW), 'dc');
    expect(dc.status).toBeNull();
    expect(dc.takenAt).toBeNull();
    expect(dc.stale).toBe(true);
    expect(dc.days).toEqual([]);
    expect(dc.fieldsChangedOn).toEqual([]);
  });

  it('keeps day entries to day, status, total and counts', () => {
    const dc = entry(shapeCities([censusRow('dc', at(HOUR))], NOW), 'dc');
    expect(dc.days).toHaveLength(1);
    const day = dc.days[0]!;
    expect(Object.keys(day)).toEqual(['day', 'status', 'total', 'counts']);
    expect(day.total).toBe(10);
    expect(Object.keys(day.counts ?? {}).sort()).toEqual([...SEVERITY_ORDER].sort());
    expect(day.counts?.[SEVERITY_ORDER[0]!]).toBe(1);
    expect(day.counts?.[SEVERITY_ORDER[3]!]).toBe(4);
  });

  it('takes name, page, city and state from the spec, not the Store', () => {
    const spec = specs.get('dc')!;
    const dc = entry(shapeCities([censusRow('dc', at(HOUR), { name: 'Forged', publisher_page: 'x' })], NOW), 'dc');
    // The extra keys make the row fail to parse, so the entry is built from the spec alone.
    expect(dc.name).toBe(spec.name);
    expect(dc.publisherPage).toBe(spec.publisherPage);
    expect(dc.city).toBe(spec.locality.city ?? null);
    expect(dc.state).toBe(spec.locality.state);
    expect(dc.days).toEqual([]);
  });

  describe('stale rule', () => {
    it('is fresh at exactly 36 hours and stale one millisecond later', () => {
      const exact = entry(shapeCities([censusRow('dc', new Date(NOW - STALE_AFTER_MS).toISOString())], NOW), 'dc');
      expect(exact.stale).toBe(false);
      const over = entry(shapeCities([censusRow('dc', new Date(NOW - STALE_AFTER_MS - 1).toISOString())], NOW), 'dc');
      expect(over.stale).toBe(true);
      expect(STALE_AFTER_MS).toBe(36 * HOUR);
    });

    it('measures from the last good day, so a fresh failure does not clear it', () => {
      const rows = [censusRow('dc', at(40 * HOUR)), failedCensusRow('dc', at(HOUR))];
      const dc = entry(shapeCities(rows, NOW), 'dc');
      expect(dc.status).toBe('feed-error');
      expect(dc.stale).toBe(true);
    });

    it('is fresh when a good day is recent even if an older failure exists', () => {
      const rows = [failedCensusRow('dc', at(50 * HOUR)), censusRow('dc', at(2 * HOUR))];
      expect(entry(shapeCities(rows, NOW), 'dc').stale).toBe(false);
    });
  });

  describe('fieldsChangedOn', () => {
    it('lists the days whose hash differs from the last good one', () => {
      const rows = [
        censusRow('dc', at(4 * DAY_MS)),
        censusRow('dc', at(3 * DAY_MS)),
        censusRow('dc', at(2 * DAY_MS)),
        censusRow('dc', at(1 * DAY_MS)),
        fieldsRow('dc', at(4 * DAY_MS), HASH_A),
        fieldsRow('dc', at(3 * DAY_MS), HASH_A),
        fieldsRow('dc', at(2 * DAY_MS), HASH_B),
        fieldsRow('dc', at(1 * DAY_MS), HASH_B),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').fieldsChangedOn).toEqual([at(2 * DAY_MS).slice(0, 10)]);
    });

    it('skips a failed day and compares across it', () => {
      const failed = zip(FIELDS_TABLE.columns, ['dc', at(3 * DAY_MS).slice(0, 10), at(3 * DAY_MS), 'field-list-failed', null, null]);
      const rows = [
        censusRow('dc', at(4 * DAY_MS)),
        fieldsRow('dc', at(4 * DAY_MS), HASH_A),
        failed,
        fieldsRow('dc', at(2 * DAY_MS), HASH_A),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').fieldsChangedOn).toEqual([]);
    });

    it('is empty when the city has no census days', () => {
      const rows = [fieldsRow('dc', at(2 * DAY_MS), HASH_A), fieldsRow('dc', at(DAY_MS), HASH_B)];
      expect(entry(shapeCities(rows, NOW), 'dc').fieldsChangedOn).toEqual([]);
    });

    // The Crew App update on 2026-12-04: the day kept the old engine's census row and the new engine's fields row,
    // whose fingerprint is made differently. Comparing it with the day before would report a change nobody made.
    it('does not compare a day whose fields row came from a later run than its census row', () => {
      const later = new Date(Date.parse(at(2 * DAY_MS)) + 5 * 60 * 1000).toISOString();
      const rows = [
        censusRow('dc', at(3 * DAY_MS), { version: '0.11.2' }),
        censusRow('dc', at(2 * DAY_MS), { version: '0.11.2' }),
        censusRow('dc', at(1 * DAY_MS), { version: '0.12.0' }),
        fieldsRow('dc', at(3 * DAY_MS), HASH_A),
        fieldsRow('dc', later, HASH_B),
        fieldsRow('dc', at(1 * DAY_MS), HASH_B),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').fieldsChangedOn).toEqual([]);
    });

    it('shows a change made on a day with a failed census on the next good day', () => {
      const rows = [
        censusRow('dc', at(4 * DAY_MS)),
        fieldsRow('dc', at(4 * DAY_MS), HASH_A),
        failedCensusRow('dc', at(3 * DAY_MS)),
        fieldsRow('dc', at(3 * DAY_MS), HASH_B),
        censusRow('dc', at(2 * DAY_MS)),
        fieldsRow('dc', at(2 * DAY_MS), HASH_B),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').fieldsChangedOn).toEqual([at(2 * DAY_MS).slice(0, 10)]);
    });

    it('shows a change made on a day whose rows came from two runs on the next good day', () => {
      const later = new Date(Date.parse(at(3 * DAY_MS)) + 5 * 60 * 1000).toISOString();
      const rows = [
        censusRow('dc', at(4 * DAY_MS)),
        fieldsRow('dc', at(4 * DAY_MS), HASH_A),
        censusRow('dc', at(3 * DAY_MS)),
        fieldsRow('dc', later, HASH_B),
        censusRow('dc', at(2 * DAY_MS)),
        fieldsRow('dc', at(2 * DAY_MS), HASH_B),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').fieldsChangedOn).toEqual([at(2 * DAY_MS).slice(0, 10)]);
    });

    it('still flags a change when the fields row is from the same run, a few milliseconds off', () => {
      const sameRun = new Date(Date.parse(at(2 * DAY_MS)) + 65).toISOString();
      const rows = [
        censusRow('dc', at(3 * DAY_MS), { version: '0.11.2' }),
        censusRow('dc', at(2 * DAY_MS), { version: '0.11.2' }),
        fieldsRow('dc', at(3 * DAY_MS), HASH_A),
        fieldsRow('dc', sameRun, HASH_B),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').fieldsChangedOn).toEqual([at(2 * DAY_MS).slice(0, 10)]);
    });
  });

  describe('countDrops', () => {
    // [lead, galvanized, unknown, non-lead] in severity order.
    function withCounts(source: string, takenAt: string, counts: readonly number[]): Record<string, unknown> {
      return censusRow(source, takenAt, {
        total: counts.reduce((a, b) => a + b, 0),
        ...Object.fromEntries(CENSUS_TABLE.columns.slice(7).map((c, i) => [c, counts[i]])),
      });
    }
    const day = (n: number) => at(n * DAY_MS).slice(0, 10);

    it('lists a fall of 11 percent in lead plus unknown', () => {
      const rows = [withCounts('dc', at(3 * DAY_MS), [100, 0, 0, 5]), withCounts('dc', at(2 * DAY_MS), [89, 0, 0, 5])];
      expect(entry(shapeCities(rows, NOW), 'dc').countDrops).toEqual([day(2)]);
    });

    it('counts unknown as well as lead', () => {
      const rows = [withCounts('dc', at(3 * DAY_MS), [50, 0, 50, 0]), withCounts('dc', at(2 * DAY_MS), [50, 0, 39, 0])];
      expect(entry(shapeCities(rows, NOW), 'dc').countDrops).toEqual([day(2)]);
    });

    it('does not list a fall of exactly 10 percent', () => {
      const rows = [withCounts('dc', at(3 * DAY_MS), [100, 0, 0, 5]), withCounts('dc', at(2 * DAY_MS), [90, 0, 0, 5])];
      expect(entry(shapeCities(rows, NOW), 'dc').countDrops).toEqual([]);
    });

    it('compares a day after a failed day with the last ok day', () => {
      const rows = [
        withCounts('dc', at(4 * DAY_MS), [100, 0, 0, 0]),
        failedCensusRow('dc', at(3 * DAY_MS)),
        withCounts('dc', at(2 * DAY_MS), [80, 0, 0, 0]),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').countDrops).toEqual([day(2)]);
    });

    it('does not list the first day', () => {
      const rows = [withCounts('dc', at(2 * DAY_MS), [0, 0, 0, 0])];
      expect(entry(shapeCities(rows, NOW), 'dc').countDrops).toEqual([]);
    });

    it('does not list a day after a day with zero lead and unknown', () => {
      const rows = [withCounts('dc', at(3 * DAY_MS), [0, 0, 0, 9]), withCounts('dc', at(2 * DAY_MS), [0, 0, 0, 1])];
      expect(entry(shapeCities(rows, NOW), 'dc').countDrops).toEqual([]);
    });

    function versioned(takenAt: string, version: string, counts: readonly number[]): Record<string, unknown> {
      return { ...withCounts('detroit', takenAt, counts), version };
    }

    it('lists Detroit when lead goes from 17126 to 0 and unknown does not change', () => {
      const rows = [
        withCounts('detroit', at(3 * DAY_MS), [17126, 0, 200000, 40]),
        withCounts('detroit', at(2 * DAY_MS), [0, 0, 200000, 40]),
      ];
      expect(entry(shapeCities(rows, NOW), 'detroit').countDrops).toEqual([day(2)]);
    });

    it('lists a day where lead rises while unknown falls 11 percent', () => {
      const rows = [
        withCounts('dc', at(3 * DAY_MS), [100, 0, 100, 0]),
        withCounts('dc', at(2 * DAY_MS), [150, 0, 89, 0]),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').countDrops).toEqual([day(2)]);
    });

    it('lists a returning version against its own earlier day, not the version in between', () => {
      const rows = [
        versioned(at(4 * DAY_MS), '0.11.2', [17126, 0, 0, 0]),
        versioned(at(3 * DAY_MS), '0.12.0', [17126, 0, 0, 0]),
        versioned(at(2 * DAY_MS), '0.11.2', [0, 0, 0, 0]),
      ];
      expect(entry(shapeCities(rows, NOW), 'detroit').countDrops).toEqual([day(2)]);
    });

    it('does not list the first day of a version, even for a fall over 10 percent', () => {
      const rows = [
        versioned(at(3 * DAY_MS), '0.3.0', [100, 0, 0, 0]),
        versioned(at(2 * DAY_MS), '0.4.0', [50, 0, 0, 0]),
      ];
      expect(entry(shapeCities(rows, NOW), 'detroit').countDrops).toEqual([]);
    });

    it('compares again within the new version after a change', () => {
      const rows = [
        versioned(at(4 * DAY_MS), '0.3.0', [100, 0, 0, 0]),
        versioned(at(3 * DAY_MS), '0.4.0', [50, 0, 0, 0]),
        versioned(at(2 * DAY_MS), '0.4.0', [40, 0, 0, 0]),
      ];
      expect(entry(shapeCities(rows, NOW), 'detroit').countDrops).toEqual([day(2)]);
    });

    it('does not list a day that is not ok', () => {
      const rows = [
        withCounts('dc', at(3 * DAY_MS), [100, 0, 0, 0]),
        failedCensusRow('dc', at(2 * DAY_MS)),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').countDrops).toEqual([]);
    });

    it('lists the day after a failed day when it fell from the nearest earlier ok day of the same version', () => {
      const rows = [
        versioned(at(4 * DAY_MS), '0.3.0', [100, 0, 0, 0]),
        { ...failedCensusRow('detroit', at(3 * DAY_MS)), version: '0.3.0' },
        versioned(at(2 * DAY_MS), '0.3.0', [80, 0, 0, 0]),
      ];
      expect(entry(shapeCities(rows, NOW), 'detroit').countDrops).toEqual([day(2)]);
    });

    it('is empty for a city with no rows, and only covers the capped days', () => {
      expect(entry(shapeCities([], NOW), 'dc').countDrops).toEqual([]);
      const rows = [
        withCounts('dc', at(100 * DAY_MS), [100, 0, 0, 0]),
        withCounts('dc', at(99 * DAY_MS), [10, 0, 0, 0]),
        ...Array.from({ length: 90 }, (_, i) => withCounts('dc', at((90 - i) * DAY_MS), [10, 0, 0, 0])),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').countDrops).toEqual([]);
    });
  });

  describe('failing rows', () => {
    it('drops a bad row for a known source and flags that source', () => {
      const bad = censusRow('dc', at(HOUR), { total: 999 });
      const good = censusRow('denver', at(HOUR));
      const result = shapeCities([bad, good], NOW);
      expect(result.flagged).toEqual(['dc']);
      expect(entry(result, 'dc').days).toEqual([]);
      expect(entry(result, 'denver').days).toHaveLength(1);
    });

    it('does not flag a row whose source is unknown, and keeps it out of the body', () => {
      const result = shapeCities([censusRow('nowhere', at(HOUR)), 'junk', null, 7], NOW);
      expect(result.flagged).toEqual([]);
      expect(JSON.stringify(result.body)).not.toContain('nowhere');
    });

    it('lists each flagged source once, sorted', () => {
      const rows = [
        censusRow('denver', at(HOUR), { total: 999 }),
        censusRow('dc', at(HOUR), { total: 999 }),
        censusRow('dc', at(2 * HOUR), { total: 999 }),
      ];
      expect(shapeCities(rows, NOW).flagged).toEqual(['dc', 'denver']);
    });

    it('keeps flagged sources out of the response body', () => {
      const result = shapeCities([censusRow('dc', at(HOUR), { total: 999 })], NOW);
      expect(Object.keys(result.body)).toEqual(['cities']);
      expect(JSON.stringify(result.body)).not.toContain('flagged');
    });
  });

  describe('day cap', () => {
    it('keeps only the latest 90 days, oldest first', () => {
      expect(MAX_DAYS).toBe(90);
      const rows = Array.from({ length: 100 }, (_, i) => censusRow('dc', at((100 - i) * DAY_MS + 0)));
      const days = entry(shapeCities(rows, NOW), 'dc').days;
      expect(days).toHaveLength(90);
      expect(days[0]!.day).toBe(at(90 * DAY_MS).slice(0, 10));
      expect(days[89]!.day).toBe(at(1 * DAY_MS).slice(0, 10));
      expect(days.map((d) => d.day)).toEqual([...days.map((d) => d.day)].sort());
    });

    it('ignores field changes older than the first kept census day', () => {
      const rows = [
        ...Array.from({ length: 95 }, (_, i) => censusRow('dc', at((95 - i) * DAY_MS))),
        fieldsRow('dc', at(94 * DAY_MS), HASH_A),
        fieldsRow('dc', at(93 * DAY_MS), HASH_B),
        fieldsRow('dc', at(20 * DAY_MS), HASH_B),
        fieldsRow('dc', at(10 * DAY_MS), HASH_A),
      ];
      expect(entry(shapeCities(rows, NOW), 'dc').fieldsChangedOn).toEqual([at(10 * DAY_MS).slice(0, 10)]);
    });
  });

  describe('source filter', () => {
    it('shapes only the named source but still flags a bad row elsewhere', () => {
      const rows = [censusRow('dc', at(HOUR)), censusRow('denver', at(HOUR), { total: 999 })];
      const result = shapeCities(rows, NOW, 'dc');
      expect(result.body.cities.map((c) => c.key)).toEqual(['dc']);
      expect(result.flagged).toEqual(['denver']);
    });

    it('returns no cities for a source that is not registered', () => {
      expect(shapeCities([], NOW, 'nowhere').body.cities).toEqual([]);
    });
  });
});
