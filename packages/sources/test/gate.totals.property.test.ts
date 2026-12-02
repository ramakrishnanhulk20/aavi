// Does not cover the value lines' classes or marks, the not-seen lines, the verdict, or the live city
// servers. It checks only that printed counts add up: per field, and over the four overall classes.
// Requirements 4.11, 5.2, 5.5, 15.5.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { main, scanValues, type Registry } from '../scripts/gate.js';
import { assertValidSpec } from '../src/spec.js';
import { SEVERITY_ORDER } from '../src/classify.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { liveSpec, withFieldList } from './helpers/fieldListStub.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const KEY = 'zztotals';
const HOST = 'totals-fixture.example';
const LEAD_MAP = { PB: 'lead', COP: 'non-lead' };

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
  wholeLine: { field: 'W', classMap: { Lead: 'lead', 'Non-Lead': 'non-lead', Unknown: 'unknown' } },
  utilitySide: { raiseOnly: [{ field: 'U', classMap: LEAD_MAP }] },
  homeSide: { raiseOnly: [{ field: 'H', classMap: LEAD_MAP }] },
} as unknown as SourceSpec;
const spec = liveSpec(rawSpec);
assertValidSpec(spec);

const registry: Registry = { specFor: (key) => (key === KEY ? spec : undefined) };
const FIELDS = ['W', 'U', 'H'];

// Listed values, unlisted text, blanks and null, so every kind of line is counted.
const cell = (listed: string[]) => fc.oneof(fc.constantFrom(...listed), fc.constantFrom('', ' ', 'Err:508', '#REF!', 'pb x'), fc.string({ maxLength: 6 }), fc.constant(null));
const group = fc.record({
  W: cell(['Lead', 'Non-Lead', 'Unknown']),
  U: cell(['PB', 'COP']),
  H: cell(['PB', 'COP']),
  n: fc.integer({ min: 0, max: 5000 }),
});
const groupList = fc.array(group, { minLength: 1, maxLength: 25 });

function lineCount(out: string[], prefix: string): number {
  const line = out.find((l) => l.startsWith(prefix));
  expect(line).toBeDefined();
  return Number((line as string).slice(prefix.length));
}

describe('gate totals', () => {
  it('Property 5: each field and the four overall classes add up to the grouped total', async () => {
    // **Validates: Requirements 4.11, 5.2, 5.5, 15.5**
    await fc.assert(
      fc.asyncProperty(groupList, async (rows) => {
        const total = rows.reduce((sum, r) => sum + r.n, 0);

        const scan = scanValues(rows.map(({ n, ...values }) => ({ values, n })), spec);
        expect(typeof scan).toBe('object');
        if (typeof scan === 'string') return;
        for (const field of FIELDS) {
          const sum = scan.values.filter((v) => v.field === field).reduce((s, v) => s + v.count, 0);
          expect(sum).toBe(total);
        }

        const fake = createFakeFetch(withFieldList(spec, (url) =>
          url.searchParams.has('returnCountOnly')
            ? { json: { count: total } }
            : { json: { features: rows.map((r) => ({ attributes: r })) } },
        ));
        const out: string[] = [];
        const code = await main([KEY], { out: (l) => out.push(l), err: () => {} }, { fetch: fake.fetch }, async () => registry);
        expect(code).toBe(0);

        expect(lineCount(out, 'rows grouped ')).toBe(total);
        let classSum = 0;
        for (const cls of SEVERITY_ORDER) classSum += lineCount(out, `rows ${cls} `);
        expect(classSum).toBe(total);

        for (const field of FIELDS) {
          let printed = 0;
          for (const line of out) {
            const cells = line.split('\t');
            if (cells[0] === 'value' && cells[1] === field) printed += Number(cells[4]);
          }
          expect(printed).toBe(total);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
