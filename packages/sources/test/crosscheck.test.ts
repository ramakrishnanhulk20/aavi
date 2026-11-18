// Does not cover failure replies, the 1,000 group cap, escaping of odd characters or the compiled output.
// Main runs with the fake transport and fake io. A milder classifier can only be passed to summarizeGroups.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { main, summarizeGroups } from '../scripts/crosscheck.js';
import { classifyRecord } from '../src/classify.js';
import { detroitSpec } from '../src/spec.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

const WHOLE = detroitSpec.wholeLine.field;
const UTILITY = detroitSpec.utilitySide?.field ?? '';
const HOME = detroitSpec.homeSide?.field ?? '';

function fakeIo() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) }, out, err };
}

function reply(...groups: Array<[string | null, string | null, string | null, number]>) {
  return {
    json: {
      features: groups.map(([w, u, h, n]) => ({ attributes: { [WHOLE]: w, [UTILITY]: u, [HOME]: h, n } })),
    },
  };
}

describe('crosscheck main', () => {
  it('sends one statistics request grouped by the three Detroit fields', async () => {
    const fake = createFakeFetch(() => reply(['Lead', 'PB', 'COP', 4]));
    const { io } = fakeIo();
    await main([], io, { fetch: fake.fetch });

    expect(fake.urls).toHaveLength(1);
    const params = new URL(fake.urls[0] as string).searchParams;
    expect(params.get('groupByFieldsForStatistics')).toBe([WHOLE, UTILITY, HOME].join(','));
  });

  it('prints one line per group, then the four totals, and exits 0 for a normal reply', async () => {
    const fake = createFakeFetch(() =>
      reply(['Lead', 'PB', 'COP', 4], ['Non-Lead', 'COP', 'COP', 10], ['Non-Lead', 'COP', 'PB', 2]),
    );
    const { io, out, err } = fakeIo();
    const code = await main([], io, { fetch: fake.fetch });

    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out).toEqual([
      'group\t"Lead"\t"PB"\t"COP"\tlead\t4',
      'group\t"Non-Lead"\t"COP"\t"COP"\tnon-lead\t10',
      'group\t"Non-Lead"\t"COP"\t"PB"\tlead\t2',
      'rows total 16',
      'rows more-severe 2',
      'rows equal 14',
      'rows less-severe 0',
    ]);
  });

  it('prints zero totals, no table lines and exits 0 for an empty reply', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [] } }));
    const { io, out } = fakeIo();
    const code = await main([], io, { fetch: fake.fetch });

    expect(code).toBe(0);
    expect(out).toEqual(['rows total 0', 'rows more-severe 0', 'rows equal 0', 'rows less-severe 0']);
  });

  it('prints the same marker for a null raw value on every line', async () => {
    const fake = createFakeFetch(() =>
      reply([null, 'COP', 'COP', 1], ['Lead', null, 'COP', 2], ['Lead', 'PB', null, 3]),
    );
    const { io, out } = fakeIo();
    await main([], io, { fetch: fake.fetch });

    const cells = out.slice(0, 3).map((line) => line.split('\t'));
    expect(cells[0]?.[1]).toBe('null');
    expect(cells[1]?.[2]).toBe('null');
    expect(cells[2]?.[3]).toBe('null');
    for (const line of out.slice(0, 3)) {
      expect(line.split('\t')).toHaveLength(6);
      expect(line).not.toContain('undefined');
    }
  });
});

describe('summarizeGroups', () => {
  const group = { values: { [WHOLE]: 'Lead', [UTILITY]: 'COP', [HOME]: 'COP' }, n: 5 };

  it('counts rows as less severe when the classifier gives a milder overall than the City_Class', () => {
    const milder: typeof classifyRecord = (row, spec) => ({ ...classifyRecord(row, spec), overall: 'non-lead' });
    const summary = summarizeGroups([group], detroitSpec, milder);

    expect(typeof summary).toBe('object');
    if (typeof summary === 'string') return;
    expect(summary.less).toBe(5);
    expect(summary.more + summary.equal + summary.less).toBe(summary.total);
    expect(summary.lines).toEqual(['group\t"Lead"\t"COP"\t"COP"\tnon-lead\t5']);
  });

  it('counts the same group as equal with the real classifier', () => {
    const summary = summarizeGroups([group], detroitSpec);
    expect(summary).toMatchObject({ more: 0, equal: 5, less: 0, total: 5 });
  });

  it('keeps the exit code rule: non-zero only when the less-severe total is above 0', () => {
    const source = readFileSync(new URL('../scripts/crosscheck.ts', import.meta.url), 'utf8');
    expect(source).toContain('return summary.less > 0 ? 1 : 0;');
  });
});
