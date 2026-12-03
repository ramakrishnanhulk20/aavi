// Does not cover what these names compute. leadWordPredicate.property.test.ts, countDrops.test.ts and
// feed.fingerprintScheme.test.ts do that.
// It checks only that the package entry exports them, as values and as types.
import { describe, expect, it } from 'vitest';
import * as entry from '../src/index.js';
import { FINGERPRINT_SCHEME, countDrops, namesGalvanized, namesLead } from '../src/index.js';
import type { CountDayInput, CountDrop, CountFall } from '../src/index.js';

describe('package entry exports the new names', () => {
  it('exports the four values', () => {
    expect(typeof namesLead).toBe('function');
    expect(typeof namesGalvanized).toBe('function');
    expect(typeof countDrops).toBe('function');
    expect(typeof (entry as Record<string, unknown>)['countDrops']).toBe('function');
  });

  it('names the fingerprint scheme fields-v2', () => {
    expect(FINGERPRINT_SCHEME).toBe('fields-v2');
  });

  it('lets each count type be used in a typed value', () => {
    const fall: CountFall = { count: 'lead', before: 100, after: 80 };
    const drop: CountDrop = { day: '2025-01-02', baseDay: '2025-01-01', fell: [fall] };
    const days: CountDayInput[] = [
      { day: '2025-01-01', status: 'ok', version: '0.12.0', counts: { lead: 100, unknown: 50 } },
      { day: '2025-01-02', status: 'ok', version: '0.12.0', counts: { lead: 80, unknown: 50 } },
    ];
    expect(countDrops(days)).toEqual([drop]);
  });
});
