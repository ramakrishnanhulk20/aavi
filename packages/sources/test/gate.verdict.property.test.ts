// Does not cover the value lines, the row totals per class, usage and registry failures, or the live
// city servers. It checks only which verdict the command prints, and its exit code, for every
// mix of a Feed failure, a count that differs and a less-severe row.
// Requirements 3.5, 6.1, 6.2, 6.3, 6.7, 15.6, 15.7.
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { main, type Registry } from '../scripts/gate.js';
import { assertValidSpec } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { liveSpec, withFieldList } from './helpers/fieldListStub.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// A hand-built source cannot produce a less-severe row, so the summary is wrapped to force that count.
const forced = vi.hoisted(() => ({ less: 0 }));
vi.mock('../scripts/crosscheck.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../scripts/crosscheck.js')>();
  return {
    ...real,
    summarizeGroups: (...args: Parameters<typeof real.summarizeGroups>) => {
      const summary = real.summarizeGroups(...args);
      if (typeof summary === 'string' || forced.less === 0) return summary;
      return { ...summary, less: forced.less };
    },
  };
});

const HOST = 'verdict-fixture.example';
const LEAD_MAP = { PB: 'lead', COP: 'non-lead' };

function makeSpec(key: string, withWholeLine: boolean): SourceSpec {
  const base = {
    key,
    name: 'Fixture Water Department',
    order: 1,
    testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
    fieldsHash: '0'.repeat(64),
    publisherPage: `https://${HOST}/lead`,
    dialect: 'arcgis',
    endpoint: `https://${HOST}/arcgis/rest/services/Lines/FeatureServer/0`,
    locality: { city: 'Fixtureville', state: 'MI', stateFips: '26', placeGeoids: ['2622000'] },
    addressField: 'ADDR',
    addressPattern: 'prefix',
    asOf: { kind: 'none' },
  };
  const spec = liveSpec((
    withWholeLine
      ? {
          ...base,
          wholeLine: { field: 'W', classMap: { Lead: 'lead', 'Non-Lead': 'non-lead', Unknown: 'unknown' } },
          utilitySide: { raiseOnly: [{ field: 'U', classMap: LEAD_MAP }] },
          homeSide: { raiseOnly: [{ field: 'H', classMap: LEAD_MAP }] },
        }
      : {
          ...base,
          utilitySide: { official: { field: 'U', classMap: LEAD_MAP } },
          homeSide: { official: { field: 'H', classMap: LEAD_MAP } },
        }
  ) as unknown as SourceSpec);
  assertValidSpec(spec);
  return spec;
}

const specs = { zzverdict: makeSpec('zzverdict', true), zzplain: makeSpec('zzplain', false) };
const registry: Registry = { specFor: (key) => (Object.hasOwn(specs, key) ? specs[key as keyof typeof specs] : undefined) };

const failures: [Scripted, string][] = [
  [{ json: { error: { code: 400, message: 'bad' } } }, 'feed-error'],
  [{ fault: 'malformed-json' }, 'bad-json'],
  [{ json: [] }, 'bad-json'],
  [{ fault: 'oversize-body' }, 'transport-limit'],
  [{ fault: 'server-error' }, 'transport-limit'],
  [{ fault: 'transport-error' }, 'transport-limit'],
  [{ fault: 'certificate-error' }, 'transport-limit'],
  [{ redirectTo: 'https://other.example/x' }, 'transport-limit'],
];
const failure = fc.constantFrom(...failures);

const group = fc.record({
  W: fc.constantFrom('Lead', 'Non-Lead', 'Unknown'),
  U: fc.constantFrom('PB', 'COP'),
  H: fc.constantFrom('PB', 'COP'),
  n: fc.integer({ min: 1, max: 500 }),
});

const scenario = fc.record({
  key: fc.constantFrom<keyof typeof specs>('zzverdict', 'zzplain'),
  rows: fc.array(group, { minLength: 1, maxLength: 12 }),
  countFailure: fc.option(failure, { nil: undefined }),
  groupFailure: fc.option(failure, { nil: undefined }),
  countOffset: fc.integer({ min: 0, max: 50 }),
  less: fc.integer({ min: 0, max: 20 }),
});

describe('gate verdict', () => {
  it('Property 6: pass exactly when no Feed failure, no count mismatch and no less-severe row occurred', async () => {
    // **Validates: Requirements 3.5, 6.1, 6.2, 6.3, 6.7, 15.6, 15.7**
    try {
      await fc.assert(
        fc.asyncProperty(scenario, async (s) => {
          const total = s.rows.reduce((sum, r) => sum + r.n, 0);
          forced.less = s.less;
          const fake = createFakeFetch(withFieldList(specs[s.key], (url) =>
            url.searchParams.has('returnCountOnly')
              ? (s.countFailure?.[0] ?? { json: { count: total + s.countOffset } })
              : (s.groupFailure?.[0] ?? { json: { features: s.rows.map((r) => ({ attributes: r })) } }),
          ));
          const out: string[] = [];
          const code = await main([s.key], { out: (l) => out.push(l), err: () => {} }, { fetch: fake.fetch }, async () => registry);

          // The group request is never made when the count request failed.
          const feedKind = s.countFailure?.[1] ?? s.groupFailure?.[1];
          const lessSevere = s.key === 'zzverdict' && s.less > 0;
          const expected =
            feedKind !== undefined ? `fail ${feedKind}` : s.countOffset > 0 ? 'fail count-mismatch' : lessSevere ? 'fail less-severe' : 'pass';

          const verdicts = out.filter((l) => l.startsWith('gate:'));
          expect(verdicts).toEqual([`gate: ${expected}`]);
          expect(out.at(-1)).toBe(`gate: ${expected}`);
          expect(code).toBe(expected === 'pass' ? 0 : 1);
          expect(fake.calls()).toBe(s.countFailure !== undefined ? 2 : 3);
        }),
        { numRuns: RUNS_HEAVY },
      );
    } finally {
      forced.less = 0;
    }
  }, 120_000);
});
