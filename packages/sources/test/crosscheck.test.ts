// Does not cover escaping of odd characters, the ArcGIS timeout or the compiled output.
// Main runs with the fake transport and fake io. A milder classifier can only be passed to summarizeGroups.
// The side-only source is a test spec handed out by a replaced specFor, because no bundled city lacks a whole-line class yet.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, summarizeGroups } from '../scripts/crosscheck.js';
import { classifyRecord } from '../src/classify.js';
import { detroitSpec, specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createCkanServer } from './helpers/ckanServer.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';

const WHOLE = detroitSpec.wholeLine?.field ?? '';
const UTILITY = detroitSpec.utilitySide?.raiseOnly?.[0]?.field ?? '';
const HOME = detroitSpec.homeSide?.raiseOnly?.[0]?.field ?? '';
const NON_LEAD_MAP = { Plastic: 'non-lead', Lead: 'lead' } as const;
const { wholeLine: _dropped, ...rest } = detroitSpec;
const SIDE_ONLY: SourceSpec = {
  ...rest,
  key: 'side-only',
  utilitySide: { official: { field: UTILITY, classMap: NON_LEAD_MAP } },
  homeSide: { official: { field: HOME, classMap: NON_LEAD_MAP } },
};

const force = vi.hoisted(() => ({ milder: false }));

vi.mock('../src/index.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/index.js')>();
  const classifyRecord: typeof real.classifyRecord = (row, spec) => {
    const record = real.classifyRecord(row, spec);
    return force.milder ? { ...record, overall: 'non-lead' } : record;
  };
  return { ...real, classifyRecord, specFor: (key: string) => (key === 'side-only' ? SIDE_ONLY : real.specFor(key)) };
});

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

describe('crosscheck main failures', () => {
  async function run(argv: string[], scripted: Scripted) {
    const fake = createFakeFetch(() => scripted);
    const { io, out, err } = fakeIo();
    const code = await main(argv, io, { fetch: fake.fetch });
    return { code, out, err, calls: fake.calls() };
  }

  it.each(['', 'nowhere', 'constructor', '__proto__'])(
    'makes no request and prints error: unknown-source for key %j',
    async (key) => {
      const r = await run([key], { json: { features: [] } });
      expect(r.calls).toBe(0);
      expect(r.err).toEqual(['error: unknown-source']);
      expect(r.out).toEqual([]);
      expect(r.code).toBe(1);
    },
  );

  it('prints error: too-many-groups and no totals when the server cut the list short', async () => {
    const r = await run([], { json: { features: [], exceededTransferLimit: true } });
    expect(r.err).toEqual(['error: too-many-groups']);
    expect(r.out).toEqual([]);
    expect(r.code).toBe(1);
  });

  it.each([
    ['feed-error', { json: { error: { code: 400, message: 'secret-text-1 Main St' } } }],
    ['bad-json', { fault: 'malformed-json' }],
    ['transport-limit', { fault: 'server-error', body: 'secret-text-1 Main St' }],
    ['bad-count', { json: { features: [{ attributes: { [WHOLE]: 'Lead', [UTILITY]: null, [HOME]: null, n: -1 } }] } }],
  ] as [string, Scripted][])('prints only error: %s and no totals', async (kind, scripted) => {
    const r = await run([], scripted);
    expect(r.err).toEqual([`error: ${kind}`]);
    expect(r.out).toEqual([]);
    expect(r.code).toBe(1);
  });

  it('prints per-class totals and exits 0 for a spec with no whole-line class', async () => {
    const fake = createFakeFetch(() =>
      reply([null, 'Lead', 'Plastic', 3], [null, 'Plastic', 'Plastic', 7], [null, 'Odd', 'Plastic', 2]),
    );
    const { io, out, err } = fakeIo();
    const code = await main(['side-only'], io, { fetch: fake.fetch });

    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out.filter((l) => l.startsWith('rows '))).toEqual([
      'rows total 12',
      'rows lead 3',
      'rows galvanized-requiring-replacement 0',
      'rows unknown 2',
      'rows non-lead 7',
    ]);
    expect(out.some((l) => l.includes('more-severe') || l.includes('less-severe'))).toBe(false);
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

describe('crosscheck group cap and timeout', () => {
  afterEach(() => {
    vi.useRealTimers();
    force.milder = false;
  });

  const arcgisGroups = (count: number) => ({
    json: {
      features: Array.from({ length: count }, (_, i) => ({
        attributes: { [WHOLE]: `w${i}`, [UTILITY]: 'COP', [HOME]: 'COP', n: 1 },
      })),
    },
  });
  const socrataGroups = (count: number) => ({
    json: Array.from({ length: count }, (_, i) => ({
      sl_category: `w${i}`,
      current_public_side_sl: 'Copper',
      customer_sl_material: 'Copper',
      n: '1',
    })),
  });

  async function run(argv: string[], scripted: Scripted) {
    const fake = createFakeFetch(() => scripted);
    const { io, out, err } = fakeIo();
    const code = await main(argv, io, { fetch: fake.fetch });
    return { code, out, err };
  }

  it('prints error: too-many-groups and no totals for an ArcGIS group count of 1,001', async () => {
    const r = await run([], arcgisGroups(1001));
    expect(r.err).toEqual(['error: too-many-groups']);
    expect(r.out).toEqual([]);
    expect(r.code).toBe(1);
  });

  it('accepts an ArcGIS group count of 1,000', async () => {
    const r = await run([], arcgisGroups(1000));
    expect(r.err).toEqual([]);
    expect(r.out).toContain('rows total 1000');
  });

  it('prints error: too-many-groups and no totals for a Socrata group count of 5,001', async () => {
    const r = await run(['nys'], socrataGroups(5001));
    expect(r.err).toEqual(['error: too-many-groups']);
    expect(r.out).toEqual([]);
    expect(r.code).toBe(1);
  });

  it('prints totals for a Socrata group count of 1,150', async () => {
    const r = await run(['nys'], socrataGroups(1150));
    expect(r.err).toEqual([]);
    expect(r.out).toContain('rows total 1150');
    expect(r.out.filter((l) => l.startsWith('group\t'))).toHaveLength(1150);
    expect(r.out).toContain('rows less-severe 0');
    expect(r.code).toBe(0);
  });

  const ckanStatuses = ['LEAD', 'NOT LEAD', 'UNKNOWN'];
  const ckanServerWith = (count: number) => {
    const leadRows = Array.from({ length: count }, (_, i) => ({
      _id: i + 1,
      parcel_id: `p${i}`,
      public_status: `u${i}`,
      private_status: ckanStatuses[i % 3],
    }));
    return createCkanServer({
      leadResource: specFor('pittsburgh')?.resource ?? '',
      leadRows,
    });
  };

  it('prints totals for a ckan group count of 5,000', async () => {
    const server = ckanServerWith(5000);
    const { io, out, err } = fakeIo();
    const code = await main(['pittsburgh'], io, { fetch: server.fetch });

    expect(err).toEqual([]);
    expect(out).toContain('rows total 5000');
    expect(out.filter((l) => l.startsWith('group\t'))).toHaveLength(5000);
    expect(code).toBe(0);
  });

  it('prints error: too-many-groups and no totals for a ckan group count of 5,001', async () => {
    const server = ckanServerWith(5001);
    const { io, out, err } = fakeIo();
    const code = await main(['pittsburgh'], io, { fetch: server.fetch });

    expect(err).toEqual(['error: too-many-groups']);
    expect(out).toEqual([]);
    expect(code).toBe(1);
  });

  it('prints error: transport-limit and no totals when the grouped ckan request times out', async () => {
    vi.useFakeTimers();
    const fake = createFakeFetch(() => ({ fault: 'timeout' }));
    const { io, out, err } = fakeIo();
    const pending = main(['pittsburgh'], io, { fetch: fake.fetch });
    await vi.advanceTimersByTimeAsync(120_001);
    const code = await pending;

    expect(err).toEqual(['error: transport-limit']);
    expect(out).toEqual([]);
    expect(code).toBe(1);
  });

  it('prints a named error and no totals when the grouped Socrata request times out', async () => {
    vi.useFakeTimers();
    const fake = createFakeFetch(() => ({ fault: 'timeout' }));
    const { io, out, err } = fakeIo();
    const pending = main(['nys'], io, { fetch: fake.fetch });
    await vi.advanceTimersByTimeAsync(120_001);
    const code = await pending;

    expect(err).toEqual(['error: transport-limit']);
    expect(out).toEqual([]);
    expect(code).toBe(1);
  });

  it('exits 1 after printing the totals when rows less severe is above 0', async () => {
    force.milder = true;
    const r = await run([], reply(['Lead', 'COP', 'COP', 5]));
    expect(r.out).toContain('rows less-severe 5');
    expect(r.code).toBe(1);
  });
});