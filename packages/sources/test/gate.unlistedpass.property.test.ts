// Does not cover failing verdicts, the other marks (blank, not seen), the value line classes, or the live
// city servers. It checks only that a report whose sole finding is an unlisted value still ends in
// gate: pass with exit 0, and that a warning line names each field holding one.
// Requirements 6.5, 15.8.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { main, type Registry } from '../scripts/gate.js';
import { assertValidSpec } from '../src/spec.js';
import { engineKeyFor } from '../src/classify.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { liveSpec, withFieldList } from './helpers/fieldListStub.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const KEY = 'zzunlistedpass';
const HOST = 'unlistedpass-fixture.example';
const LEAD_MAP = { PB: 'lead', COP: 'non-lead' };
const W_MAP = { Lead: 'lead', 'Non-Lead': 'non-lead', Unknown: 'unknown' };

const rawSpec = {
  key: KEY,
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
  wholeLine: { field: 'W', classMap: W_MAP },
  utilitySide: { raiseOnly: [{ field: 'U', classMap: LEAD_MAP }] },
  homeSide: { raiseOnly: [{ field: 'H', classMap: LEAD_MAP }] },
} as unknown as SourceSpec;
const spec = liveSpec(rawSpec);
assertValidSpec(spec);

const registry: Registry = { specFor: (key) => (key === KEY ? spec : undefined) };
const MAPS: Record<string, Record<string, string>> = { W: W_MAP, U: LEAD_MAP, H: LEAD_MAP };

// Text that is not blank and is not an own key of the field's map, so the gate marks it unlisted.
const unlisted = (field: string) =>
  fc
    .oneof(
      fc.constantFrom('Err:508', '#REF!', 'pb x', 'lead', 'LEAD', 'P B', 'Non Lead', 'cop'),
      fc.string({ minLength: 1, maxLength: 8 }),
    )
    .filter((s) => {
      const key = engineKeyFor(s);
      return key !== null && !Object.hasOwn(MAPS[field] as object, key);
    });
const listed = (field: string) => fc.constantFrom(...Object.keys(MAPS[field] as object));

// A row may hold a listed or an unlisted value in each field. Whole line W never ranks above the overall class,
// because the overall class is the most severe side and always includes W.
const cell = (field: string) => fc.oneof({ weight: 2, arbitrary: listed(field) }, { weight: 1, arbitrary: unlisted(field) });
const row = fc.record({ W: cell('W'), U: cell('U'), H: cell('H'), n: fc.integer({ min: 1, max: 5000 }) });

const rows = fc
  .array(row, { minLength: 1, maxLength: 20 })
  .filter((list) => list.some((r) => (['W', 'U', 'H'] as const).some((f) => !Object.hasOwn(MAPS[f] as object, engineKeyFor(r[f]) ?? ''))));

describe('gate: unlisted values alone', () => {
  it('Property 7: a report whose only finding is an unlisted value still passes', async () => {
    // **Validates: Requirements 6.5, 15.8**
    await fc.assert(
      fc.asyncProperty(rows, async (list) => {
        const total = list.reduce((sum, r) => sum + r.n, 0);
        const fake = createFakeFetch(withFieldList(spec, (url) =>
          url.searchParams.has('returnCountOnly')
            ? { json: { count: total } }
            : { json: { features: list.map((r) => ({ attributes: r })) } },
        ));
        const out: string[] = [];
        const code = await main([KEY], { out: (l) => out.push(l), err: () => {} }, { fetch: fake.fetch }, async () => registry);

        expect(code).toBe(0);
        expect(out.at(-1)).toBe('gate: pass');
        expect(out.some((l) => l.startsWith('gate: fail'))).toBe(false);
        expect(out).toContain('rows less-severe 0');
        expect(out).toContain(`rows total ${total}`);
        expect(out).toContain(`rows grouped ${total}`);

        const expected = (['W', 'U', 'H'] as const).filter((f) => list.some((r) => !Object.hasOwn(MAPS[f] as object, engineKeyFor(r[f]) ?? '')));
        const warned = out
          .filter((l) => l.startsWith('warning: '))
          .map((l) => /^warning: field (\S+) has \d+ unlisted value\(s\)$/.exec(l)?.[1]);
        expect(warned.sort()).toEqual([...expected].sort());
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
