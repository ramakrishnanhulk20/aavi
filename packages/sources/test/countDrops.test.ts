// Does not cover random input sequences or the site's use of the rule.
// Those are the property tests in countDrops.property.test.ts and countDrops.fell.property.test.ts.
import { describe, expect, it } from 'vitest';
import { countDrops, type CountDayInput } from '../src/countDrops.js';

function day(
  d: string,
  lead: number,
  unknown: number,
  over: Partial<CountDayInput> = {},
): CountDayInput {
  return { day: d, status: 'ok', version: '0.11.0', counts: { lead, unknown }, ...over };
}

describe('countDrops listed days', () => {
  it('lists Detroit when lead falls from 17126 to 0 and unknown is unchanged', () => {
    const out = countDrops([day('2025-01-01', 17126, 5000), day('2025-01-02', 0, 5000)]);
    expect(out).toEqual([
      {
        day: '2025-01-02',
        baseDay: '2025-01-01',
        fell: [{ count: 'lead', before: 17126, after: 0 }],
      },
    ]);
  });

  it('lists a day where lead rises while unknown falls 11 percent', () => {
    const out = countDrops([day('2025-01-01', 1000, 1000), day('2025-01-02', 1500, 890)]);
    expect(out).toEqual([
      {
        day: '2025-01-02',
        baseDay: '2025-01-01',
        fell: [{ count: 'unknown', before: 1000, after: 890 }],
      },
    ]);
  });

  it('lists a day after a non-ok day when it fell from the nearest earlier ok day of the same version', () => {
    const out = countDrops([
      day('2025-01-01', 1000, 100),
      { day: '2025-01-02', status: 'failed', version: '0.11.0', counts: null },
      day('2025-01-03', 800, 100),
    ]);
    expect(out).toEqual([
      {
        day: '2025-01-03',
        baseDay: '2025-01-01',
        fell: [{ count: 'lead', before: 1000, after: 800 }],
      },
    ]);
  });

  it('ignores a non-ok day that has counts and never uses it as a base', () => {
    const out = countDrops([
      day('2025-01-01', 1000, 100),
      day('2025-01-02', 10, 10, { status: 'source-changed' }),
      day('2025-01-03', 950, 100),
    ]);
    expect(out).toEqual([]);
  });
});

describe('countDrops days that are not listed', () => {
  it('does not list a non-ok day itself, even with a large fall', () => {
    const out = countDrops([
      day('2025-01-01', 1000, 1000),
      day('2025-01-02', 0, 0, { status: 'failed' }),
    ]);
    expect(out).toEqual([]);
  });

  it('lists a returning version against its own earlier day, across a different version', () => {
    const out = countDrops([
      day('2025-01-01', 17126, 0, { version: '0.11.2' }),
      day('2025-01-02', 17126, 0, { version: '0.12.0' }),
      day('2025-01-03', 0, 0, { version: '0.11.2' }),
    ]);
    expect(out).toEqual([
      {
        day: '2025-01-03',
        baseDay: '2025-01-01',
        fell: [{ count: 'lead', before: 17126, after: 0 }],
      },
    ]);
  });

  it('lists a fall measured from the new version base', () => {
    const out = countDrops([
      day('2025-01-01', 1000, 1000, { version: '0.11.0' }),
      day('2025-01-02', 500, 1000, { version: '0.12.0' }),
      day('2025-01-03', 100, 1000, { version: '0.12.0' }),
    ]);
    expect(out).toEqual([
      {
        day: '2025-01-03',
        baseDay: '2025-01-02',
        fell: [{ count: 'lead', before: 500, after: 100 }],
      },
    ]);
  });

  it('does not compare a class whose base count is zero', () => {
    const out = countDrops([day('2025-01-01', 0, 0), day('2025-01-02', 0, 0)]);
    expect(out).toEqual([]);
  });

  it('does not list the first day', () => {
    expect(countDrops([day('2025-01-01', 0, 0)])).toEqual([]);
    expect(countDrops([])).toEqual([]);
  });

  it('does not list an exact 10 percent fall', () => {
    expect(countDrops([day('2025-01-01', 1000, 1000), day('2025-01-02', 900, 900)])).toEqual([]);
  });
});

describe('countDrops fell shape', () => {
  it('holds only lead when only lead fell', () => {
    const [drop] = countDrops([day('2025-01-01', 200, 100), day('2025-01-02', 100, 100)]);
    expect(drop).toEqual({
      day: '2025-01-02',
      baseDay: '2025-01-01',
      fell: [{ count: 'lead', before: 200, after: 100 }],
    });
  });

  it('holds only unknown when only unknown fell', () => {
    const [drop] = countDrops([day('2025-01-01', 200, 100), day('2025-01-02', 200, 50)]);
    expect(drop).toEqual({
      day: '2025-01-02',
      baseDay: '2025-01-01',
      fell: [{ count: 'unknown', before: 100, after: 50 }],
    });
  });

  it('holds both, lead first, when both fell', () => {
    const [drop] = countDrops([day('2025-01-01', 200, 100), day('2025-01-02', 100, 50)]);
    expect(drop).toEqual({
      day: '2025-01-02',
      baseDay: '2025-01-01',
      fell: [
        { count: 'lead', before: 200, after: 100 },
        { count: 'unknown', before: 100, after: 50 },
      ],
    });
  });

  it('measures each later day from the nearest earlier ok day, not the first day', () => {
    const out = countDrops([
      day('2025-01-01', 1000, 0),
      day('2025-01-02', 500, 0),
      day('2025-01-03', 100, 0),
    ]);
    expect(out.map((d) => [d.day, d.baseDay])).toEqual([
      ['2025-01-02', '2025-01-01'],
      ['2025-01-03', '2025-01-02'],
    ]);
  });
});
