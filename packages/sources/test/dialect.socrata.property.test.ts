// Does not cover: the lookup flow after a reply (see lookup tests), the app token header,
// timeouts, or the ArcGIS request text (see dialect.arcgis.property.test.ts).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as socrata from '../src/dialects/socrata.js';
import {
  queryAddressAt,
  queryCandidates,
  queryGroupedCounts,
  groupCap,
  readFeedReply,
  ROW_ID_PROPERTY,
} from '../src/feed.js';
import { buildSampleWhere, MATCH_ALL } from '../src/where.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { extendedSourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const socrataSpec: fc.Arbitrary<SourceSpec> = extendedSourceSpec.filter((s) => s.dialect === 'socrata');

function declaredPartFields(spec: SourceSpec): string[] {
  const parts = [
    spec.wholeLine,
    spec.utilitySide?.official,
    ...(spec.utilitySide?.raiseOnly ?? []),
    spec.homeSide?.official,
    ...(spec.homeSide?.raiseOnly ?? []),
  ];
  return parts.filter((p) => p !== undefined).map((p) => p.field);
}

function expectedFields(spec: SourceSpec): string[] {
  const names = [spec.addressField, ...declaredPartFields(spec)];
  if (spec.asOf.kind === 'row-field') names.push(spec.asOf.field);
  if (spec.cityField !== undefined) names.push(spec.cityField);
  if (spec.zipField !== undefined) names.push(spec.zipField);
  return [...new Set(names)];
}

function paramsOf(url: string): { base: string; params: URLSearchParams } {
  const parsed = new URL(url);
  return { base: `${parsed.origin}${parsed.pathname}`, params: parsed.searchParams };
}

function jsonRoute(body: unknown) {
  return createFakeFetch(() => ({ json: body }));
}

const whereText = fc.oneof(
  fc.string({ maxLength: 60 }),
  fc.string({ unit: fc.constantFrom(..."&=%+#?'\" $:/ ".split('')), maxLength: 30 }),
);

const ROW_ID = /^row-[a-z0-9]{4}(?:[-._~][a-z0-9]{4}){2}$/;
const idGroup = fc.stringMatching(/^[a-z0-9]{4}$/);
const rowIdText = fc
  .tuple(idGroup, fc.constantFrom('.', '-', '_', '~'), idGroup, fc.constantFrom('.', '-', '_', '~'), idGroup)
  .map((p) => `row-${p.join('')}`);

const CANONICAL = /^(0|[1-9][0-9]*)$/;

describe('socrata dialect properties', () => {
  // Feature: socrata-nys, Property 6: Socrata candidate request carries only declared columns
  // **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 7.1, 7.2, 7.4, 9.3**
  it('Property 6: candidate request carries only declared columns', async () => {
    await fc.assert(
      fc.asyncProperty(socrataSpec, whereText, async (spec, where) => {
        const ff = jsonRoute([]);
        const deps: Deps = { fetch: ff.fetch };
        await queryCandidates(spec, where, deps);
        expect(ff.urls).toHaveLength(1);
        const { base, params } = paramsOf(ff.urls[0] as string);
        expect(base).toBe(spec.endpoint);
        expect([...params.keys()].sort()).toEqual(['$limit', '$select', '$where']);
        expect(params.get('$select')).toBe([':id', ...expectedFields(spec)].join(','));
        expect(params.get('$where')).toBe(where);
        expect(params.get('$limit')).toBe('6');
        const declared = new Set([':id', ...expectedFields(spec)]);
        for (const column of (params.get('$select') as string).split(',')) {
          expect(declared.has(column)).toBe(true);
        }
        if (spec.cityField !== undefined && spec.zipField !== undefined) {
          const select = (params.get('$select') as string).split(',');
          expect(select.indexOf(spec.zipField)).toBeGreaterThan(select.indexOf(spec.cityField));
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  // Feature: socrata-nys, Property 7: Socrata candidate replies are complete, incomplete or a named failure
  // **Validates: Requirements 2.5, 2.6, 2.7, 2.9, 19.2**
  describe('Property 7: candidate replies', () => {
    const idValue = fc.oneof(
      { weight: 8, arbitrary: fc.string({ minLength: 1, maxLength: 12 }) },
      { weight: 1, arbitrary: fc.constant('') },
      { weight: 1, arbitrary: fc.constantFrom(null, 7, 1.5, true, {}, []) },
    );
    const rowFor = (fields: string[]) =>
      fc
        .tuple(
          fc.option(idValue, { nil: undefined, freq: 8 }),
          fc.array(fc.boolean(), { minLength: fields.length, maxLength: fields.length }),
          fc.array(fc.jsonValue(), { minLength: fields.length, maxLength: fields.length }),
          fc.array(fc.string({ minLength: 1, maxLength: 8 }).map((k) => `extra_${k}`), { maxLength: 3 }),
        )
        .map(([id, keep, values, extras]) => {
          const row: Record<string, unknown> = {};
          if (id !== undefined) row[':id'] = id;
          fields.forEach((f, i) => {
            if (keep[i]) row[f] = values[i];
          });
          for (const e of extras) if (!fields.includes(e)) row[e] = 'x';
          return row;
        });

    it('rows, incomplete or bad-shape for arrays of objects', () => {
      fc.assert(
        fc.property(
          socrataSpec.chain((spec) =>
            fc.tuple(fc.constant(spec), fc.array(rowFor(expectedFields(spec)), { maxLength: 9 })),
          ),
          ([spec, body]) => {
            const fields = expectedFields(spec);
            const out = readFeedReply(body, spec);
            const idOk = (r: unknown) => {
              const id = (r as Record<string, unknown>)[':id'];
              return typeof id === 'string' && id !== '';
            };
            if (!body.every(idOk)) {
              expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
              return;
            }
            if (body.length >= 6) {
              expect(out).toEqual({ kind: 'incomplete' });
              return;
            }
            expect(out.kind).toBe('rows');
            if (out.kind !== 'rows') return;
            expect(out.rows).toHaveLength(body.length);
            out.rows.forEach((row, i) => {
              expect(Object.keys(row).sort()).toEqual([...fields, ROW_ID_PROPERTY].sort());
              expect(row[ROW_ID_PROPERTY]).toBe((body[i] as Record<string, unknown>)[':id']);
              for (const f of fields) {
                const src = body[i] as Record<string, unknown>;
                expect(row[f]).toEqual(Object.hasOwn(src, f) ? src[f] : null);
              }
            });
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    }, 120_000);

    it('bad-shape for anything that is not an array of objects', () => {
      fc.assert(
        fc.property(
          socrataSpec,
          fc.oneof(
            fc.jsonValue().filter((v) => !Array.isArray(v)),
            fc.array(fc.jsonValue(), { maxLength: 8 }).filter((a) => a.some((e) => typeof e !== 'object' || e === null || Array.isArray(e))),
          ),
          (spec, body) => {
            expect(readFeedReply(body, spec)).toEqual({ kind: 'failed', reason: 'bad-shape' });
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    });
  });

  // Feature: socrata-nys, Property 9: Socrata grouped request always carries a limit
  // **Validates: Requirements 3.1, 3.2, 7.4**
  it('Property 9: grouped request always carries a limit', () => {
    fc.assert(
      fc.property(
        socrataSpec.chain((spec) => {
          const names = expectedFields(spec);
          return fc.tuple(fc.constant(spec), fc.shuffledSubarray(names, { minLength: 1 }));
        }),
        ([spec, fields]) => {
          const cap = groupCap(spec);
          const { base, params } = paramsOf(socrata.groupedUrl(spec, fields, cap));
          const list = fields.join(',');
          expect(base).toBe(spec.endpoint);
          expect([...params.keys()].sort()).toEqual(['$group', '$limit', '$order', '$select']);
          expect(params.get('$select')).toBe(`${list},count(*) as n`);
          expect(params.get('$group')).toBe(list);
          expect(params.get('$order')).toBe(list);
          expect(params.get('$limit')).toBe(String(cap + 1));
          expect(params.has('$where')).toBe(false);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 10: The group cap decides complete or truncated
  // **Validates: Requirements 3.3, 3.5, 3.6, 3.7, 3.9**
  it(
    'Property 10: the group cap decides complete or truncated',
    async () => {
      const wholeSpec = extendedSourceSpec.filter((s) => s.wholeLine !== undefined);
      await fc.assert(
        fc.asyncProperty(
          wholeSpec,
          fc.boolean(),
          fc.integer({ min: 2, max: 7 }),
          fc.nat(2000),
          fc.integer({ min: 0, max: 3 }),
          async (spec, serverFlag, omitEvery, lengthSeed, boundary) => {
            const cap = groupCap(spec);
            expect(cap).toBe(spec.dialect === 'socrata' ? 5000 : 1000);
            const length = boundary === 0 ? lengthSeed % (cap + 3) : cap - 1 + (boundary - 1);
            const field = (spec.wholeLine as { field: string }).field;
            const rows = Array.from({ length }, (_, i) => {
              const row: Record<string, unknown> = { n: spec.dialect === 'socrata' ? String(i + 1) : i + 1 };
              if (spec.dialect !== 'socrata' || i % omitEvery !== 0) row[field] = `v${i}`;
              return row;
            });
            const body =
              spec.dialect === 'socrata'
                ? rows
                : {
                    features: rows.map((attributes) => ({ attributes })),
                    ...(serverFlag ? { exceededTransferLimit: true } : {}),
                  };
            const ff = jsonRoute(body);
            const out = await queryGroupedCounts(spec, { fetch: ff.fetch });
            const cut = length > cap || (spec.dialect === 'arcgis' && serverFlag);
            if (cut) {
              expect(out).toEqual({ kind: 'truncated' });
              return;
            }
            expect(out.kind).toBe('groups');
            if (out.kind !== 'groups') return;
            expect(out.groups).toHaveLength(length);
            if (spec.dialect === 'socrata') {
              out.groups.forEach((g, i) => {
                expect(g.value).toBe(i % omitEvery === 0 ? null : `v${i}`);
              });
            }
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    },
    120_000,
  );

  // Feature: socrata-nys, Property 11: A Socrata text count is accepted only in canonical form
  // **Validates: Requirements 3.8, 4.2, 4.3, 4.6**
  describe('Property 11: text counts', () => {
    it('reads every safe whole number written in canonical form', () => {
      fc.assert(
        fc.property(fc.maxSafeNat(), (n) => {
          expect(socrata.readTextCount(String(n))).toBe(n);
        }),
        { numRuns: RUNS_HEAVY },
      );
    });

    it('refuses every other text', () => {
      const nonCanonical = fc.oneof(
        fc.maxSafeNat().map((n) => `-${n}`),
        fc.maxSafeNat().map((n) => `+${n}`),
        fc.integer({ min: 1, max: 1_000_000 }).map((n) => `0${n}`),
        fc.maxSafeNat().map((n) => `${n}.0`),
        fc.maxSafeNat().map((n) => `${n}e3`),
        fc.maxSafeNat().map((n) => ` ${n}`),
        fc.maxSafeNat().map((n) => `${n} `),
        fc.maxSafeNat().map((n) => `${n}\n`),
        fc.bigInt({ min: 2n ** 53n, max: 2n ** 80n }).map(String),
        fc.constantFrom('', '-', '.', 'NaN', 'Infinity', '0x10', '1,000', '１２'),
        fc.string({ maxLength: 12 }).filter((s) => !CANONICAL.test(s)),
      );
      fc.assert(
        fc.property(nonCanonical, (text) => {
          expect(socrata.readTextCount(text)).toBeNull();
        }),
        { numRuns: RUNS_HEAVY },
      );
    });

    it('refuses every value that is not text, and a group with such an n carries null', () => {
      const notText = fc.oneof(
        fc.integer(),
        fc.double(),
        fc.constant(null),
        fc.constant(undefined),
        fc.boolean(),
        fc.array(fc.string(), { maxLength: 2 }),
        fc.dictionary(fc.string({ maxLength: 4 }), fc.string({ maxLength: 4 })),
      );
      fc.assert(
        fc.property(notText, (value) => {
          expect(socrata.readTextCount(value)).toBeNull();
          const read = socrata.readGroups([{ k: 'a', n: value }], ['k']);
          expect(read.kind).toBe('rows');
          if (read.kind === 'rows') expect(read.rows[0]?.n).toBeNull();
        }),
        { numRuns: RUNS_HEAVY },
      );
    });
  });

  // Feature: socrata-nys, Property 12: Socrata count request and reply
  // **Validates: Requirements 4.1, 4.4**
  describe('Property 12: count request and reply', () => {
    it('sends where only when the text is not match-all', () => {
      fc.assert(
        fc.property(
          socrataSpec,
          fc.oneof(whereText, fc.constant(MATCH_ALL), fc.constant(undefined)),
          (spec, where) => {
            const { base, params } = paramsOf(socrata.countUrl(spec, where));
            expect(base).toBe(spec.endpoint);
            expect(params.get('$select')).toBe('count(*) as n');
            const sendsWhere = where !== undefined && where !== MATCH_ALL;
            expect([...params.keys()].sort()).toEqual(sendsWhere ? ['$select', '$where'] : ['$select']);
            if (sendsWhere) expect(params.get('$where')).toBe(where);
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    });

    it('returns a count only for one object with a canonical text n', () => {
      const nValue = fc.oneof(
        fc.maxSafeNat().map(String),
        fc.jsonValue(),
        fc.string({ maxLength: 8 }),
      );
      const row = fc.oneof(
        nValue.map((n) => ({ n })),
        fc.constant({} as Record<string, unknown>),
        fc.dictionary(fc.string({ maxLength: 5 }).filter((k) => k !== 'n' && k !== '__proto__'), fc.jsonValue(), { maxKeys: 3 }),
      );
      const body = fc.oneof(fc.array(row, { maxLength: 3 }), fc.jsonValue());
      fc.assert(
        fc.property(body, (b) => {
          const out = socrata.readCount(b);
          const only = Array.isArray(b) && b.length === 1 ? b[0] : undefined;
          const isObj = typeof only === 'object' && only !== null && !Array.isArray(only);
          if (!isObj) {
            expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
            return;
          }
          const record = only as Record<string, unknown>;
          if (!Object.hasOwn(record, 'n')) {
            expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
            return;
          }
          const n = record.n;
          if (typeof n === 'string' && CANONICAL.test(n) && Number.isSafeInteger(Number(n))) {
            expect(out).toEqual({ kind: 'count', count: Number(n) });
          } else {
            expect(out).toEqual({ kind: 'bad-count' });
          }
        }),
        { numRuns: RUNS_HEAVY },
      );
    });
  });

  // Feature: socrata-nys, Property 13: Socrata sample read by position (step one selects only the row id)
  // **Validates: Requirements 5.1, 5.2, 5.3, 7.4**
  it('Property 13: sample read by position', async () => {
    await fc.assert(
      fc.asyncProperty(socrataSpec, fc.nat(100000), async (spec, index) => {
        const ff = jsonRoute([]);
        const out = await queryAddressAt(spec, index, { fetch: ff.fetch });
        const where = buildSampleWhere(spec);
        if (where === null) {
          expect(out).toEqual({ kind: 'error' });
          expect(ff.urls).toHaveLength(0);
          return;
        }
        expect(ff.urls).toHaveLength(1);
        const { base, params } = paramsOf(ff.urls[0] as string);
        expect(base).toBe(spec.endpoint);
        const sendsWhere = where !== MATCH_ALL;
        expect([...params.keys()].sort()).toEqual(
          (sendsWhere ? ['$limit', '$offset', '$order', '$select', '$where'] : ['$limit', '$offset', '$order', '$select']).sort(),
        );
        expect(params.get('$select')).toBe(':id');
        expect(params.get('$order')).toBe(':id');
        expect(params.get('$offset')).toBe(String(index));
        expect(params.get('$limit')).toBe('1');
        if (sendsWhere) expect(params.get('$where')).toBe(where);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 13b: Socrata sample read by row id (step two)
  // **Validates: Requirements 5.1, 5.2, 5.3, 7.4**
  it('Property 13b: a good row id gets a second request for the address fields only', async () => {
    await fc.assert(
      fc.asyncProperty(socrataSpec, fc.nat(100000), rowIdText, async (spec, index, id) => {
        const ff = createFakeFetch((url) => ({
          json: url.searchParams.get('$select') === ':id' ? [{ ':id': id }] : [{}],
        }));
        const out = await queryAddressAt(spec, index, { fetch: ff.fetch });
        if (buildSampleWhere(spec) === null) return;
        expect(ff.urls).toHaveLength(2);
        const { base, params } = paramsOf(ff.urls[1] as string);
        expect(base).toBe(spec.endpoint);
        expect([...params.keys()].sort()).toEqual(['$limit', '$select', '$where']);
        expect(params.get('$select')).toBe(
          spec.zipField === undefined ? spec.addressField : `${spec.addressField},${spec.zipField}`,
        );
        expect(params.get('$where')).toBe(`:id = '${id}'`);
        expect(params.get('$limit')).toBe('1');
        expect(out).toEqual({ kind: 'address', address: null, zip: null });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 13c: a refused row id makes no second request
  // **Validates: Requirements 5.1, 5.2, 5.3, 7.4**
  it('Property 13c: a refused or missing row id makes no second request and is unresolved', async () => {
    const refused = fc.oneof(
      fc.string({ maxLength: 40 }).filter((s) => !ROW_ID.test(s)),
      fc.constantFrom(null, 7, true, {}, [], "row-ab12.cd34_ef56'", 'ROW-AB12.CD34_EF56'),
    );
    await fc.assert(
      fc.asyncProperty(socrataSpec, refused, async (spec, id) => {
        const bodies: unknown[] = [[{ ':id': id }], [{}]];
        for (const body of bodies) {
          const ff = jsonRoute(body);
          const out = await queryAddressAt(spec, 5, { fetch: ff.fetch });
          if (buildSampleWhere(spec) === null) return;
          expect(out).toEqual({ kind: 'unresolved' });
          expect(ff.urls).toHaveLength(1);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 13d: step two must return exactly one row
  // **Validates: Requirements 5.1, 5.2, 5.3, 7.4**
  it('Property 13d: a second reply that is not exactly one row is unresolved', async () => {
    await fc.assert(
      fc.asyncProperty(socrataSpec, rowIdText, fc.nat(4), async (spec, id, extra) => {
        if (extra === 1) return;
        const ff = createFakeFetch((url) => ({
          json: url.searchParams.get('$select') === ':id' ? [{ ':id': id }] : Array.from({ length: extra }, () => ({})),
        }));
        const out = await queryAddressAt(spec, 0, { fetch: ff.fetch });
        if (buildSampleWhere(spec) === null) return;
        expect(out).toEqual({ kind: 'unresolved' });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
