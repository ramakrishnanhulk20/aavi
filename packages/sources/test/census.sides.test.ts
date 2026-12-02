// Does not cover feed-error and transport failures.
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { census, CensusError } from '../src/census.js';
import { classifyRecord } from '../src/classify.js';
import { detroitSpec, specFor } from '../src/specs.js';
import type { Class, SourceSpec } from '../src/types.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const utilityRaise = detroitSpec.utilitySide?.raiseOnly?.[0];
const homeRaise = detroitSpec.homeSide?.raiseOnly?.[0];
if (!utilityRaise || !homeRaise) throw new Error('the Detroit spec must declare both side fields');

// Detroit's endpoint and fields, with each side's material read as its official part and no whole-line class.
const sideSpec: SourceSpec = {
  key: detroitSpec.key,
  name: detroitSpec.name,
  order: detroitSpec.order,
  testBuilding: detroitSpec.testBuilding,
  fieldsHash: detroitSpec.fieldsHash,
  publisherPage: detroitSpec.publisherPage,
  dialect: detroitSpec.dialect,
  endpoint: detroitSpec.endpoint,
  locality: detroitSpec.locality,
  addressField: detroitSpec.addressField,
  addressPattern: detroitSpec.addressPattern,
  asOf: detroitSpec.asOf,
  utilitySide: { official: { field: utilityRaise.field, classMap: utilityRaise.classMap } },
  homeSide: { official: { field: homeRaise.field, classMap: homeRaise.classMap } },
};

const packageJsonVersion = (
  JSON.parse(readFileSync(`${PACKAGE_FOLDER}/package.json`, 'utf8')) as { version: string }
).version;

const utilityKeys = Object.keys(utilityRaise.classMap);
const homeKeys = Object.keys(homeRaise.classMap);

const rawFrom = (keys: string[]) =>
  fc.oneof(
    { weight: 6, arbitrary: fc.constantFrom(...keys) },
    { weight: 2, arbitrary: fc.constant(null) },
    { weight: 1, arbitrary: fc.constantFrom('', ' ', 'Err:508', '#REF!', 'constructor', '__proto__') },
    { weight: 1, arbitrary: fc.string({ maxLength: 8 }) },
  );

const groups = fc.array(
  fc.record({ utility: rawFrom(utilityKeys), home: rawFrom(homeKeys), n: fc.nat({ max: 100_000 }) }),
  { maxLength: 25 },
);

describe('census side only', () => {
  it('Property 19: Side-only census follows the lookup rule', async () => {
    // Feature: source-shapes, Property 19: Side-only census follows the lookup rule
    // **Validates: Requirements 9.2, 9.3, 9.4, 9.8**
    await fc.assert(
      fc.asyncProperty(groups, async (list) => {
        const features = list.map(({ utility, home, n }) => ({
          attributes: { [utilityRaise.field]: utility, [homeRaise.field]: home, n },
        }));
        const fake = createFakeFetch(() => ({ json: { features } }));
        const result = await census(sideSpec, { fetch: fake.fetch });

        const perClass: Record<Class, number> = {
          lead: 0,
          'galvanized-requiring-replacement': 0,
          unknown: 0,
          'non-lead': 0,
        };
        const perKey = new Map<string, number>();
        let sum = 0;
        for (const { utility, home, n } of list) {
          const overall = classifyRecord(
            { [utilityRaise.field]: utility, [homeRaise.field]: home },
            sideSpec,
          ).overall;
          perClass[overall] += n;
          sum += n;
          const key = JSON.stringify([utility, home]);
          perKey.set(key, (perKey.get(key) ?? 0) + n);
        }

        expect(result.counts).toEqual(perClass);
        expect(result.total).toBe(sum);
        expect(Object.values(result.counts).reduce((a, b) => a + b, 0)).toBe(result.total);
        expect(result.basis).toBe('combined sides');
        expect(result.version).toBe(packageJsonVersion);
        expect(result.source).toBe(sideSpec.key);
        expect(Object.keys(result.rawCounts).sort()).toEqual([...perKey.keys()].sort());
        for (const [key, n] of perKey) expect(result.rawCounts[key]).toBe(n);
        expect(fake.calls()).toBe(1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 20: A bad grouped reply gives a named error and no counts', async () => {
    // Feature: source-shapes, Property 20: A bad grouped reply gives a named error and no counts
    // **Validates: Requirements 8.7, 8.9, 9.5, 9.6, 9.7, 9.9**
    const wholeLine = detroitSpec.wholeLine;
    if (!wholeLine) throw new Error('the Detroit spec must declare a whole-line class');

    const goodRaw = fc.oneof(fc.constantFrom('PB', 'COPPER', ''), fc.constant(null), fc.integer({ min: 0, max: 9 }));
    const goodN = fc.nat({ max: 1000 });
    const badN = fc.oneof(
      fc.integer({ min: -1_000_000, max: -1 }),
      fc.double({ noNaN: true, noDefaultInfinity: true }).filter((x) => !Number.isInteger(x)),
      fc.constantFrom('5', 'NaN', '', null, true, {}, [], Number.MAX_SAFE_INTEGER + 2, 1e300),
      fc.constant(undefined),
    );
    const badRaw = fc.oneof(
      fc.boolean(),
      fc.double({ noNaN: true, noDefaultInfinity: true }).filter((x) => !Number.isInteger(x)),
      fc.constantFrom({}, [], [1], { a: 1 }, 1e300),
      fc.constant(undefined),
    );

    type Path = 'whole-line' | 'side-only';
    // One group on the chosen path. Missing properties stay missing so the reply is plain JSON.
    const feature = (path: Path, raw: unknown, other: unknown, n: unknown) => {
      const attributes: Record<string, unknown> =
        path === 'whole-line'
          ? { [wholeLine.field]: raw }
          : { [utilityRaise.field]: raw, [homeRaise.field]: other };
      if (n !== undefined) attributes.n = n;
      for (const key of Object.keys(attributes)) if (attributes[key] === undefined) delete attributes[key];
      return { attributes };
    };
    // Valid raw values for the whole-line path must be strings or null.
    const goodFor = (path: Path, raw: unknown) => (path === 'whole-line' ? (typeof raw === 'number' ? 'PB' : raw) : raw);

    const path = fc.constantFrom<Path>('whole-line', 'side-only');
    const goodGroup = (p: Path) => fc.tuple(goodRaw, goodRaw, goodN).map(([a, b, n]) => feature(p, goodFor(p, a), b, n));

    const bad = fc
      .tuple(path, fc.constantFrom('bad-count', 'bad-json', 'too-many-groups-flag', 'too-many-groups-size'))
      .chain(([p, mode]) =>
        fc.tuple(fc.constant(p), fc.constant(mode), fc.array(goodGroup(p), { maxLength: 4 }), fc.array(goodGroup(p), { maxLength: 4 }), badN, badRaw, goodRaw, goodN),
      )
      .map(([p, mode, before, after, n, raw, other, goodCount]) => {
        const spec = p === 'whole-line' ? detroitSpec : sideSpec;
        if (mode === 'bad-count') {
          return { spec, kind: 'bad-count', body: { features: [...before, feature(p, 'PB', other, n), ...after] } };
        }
        if (mode === 'bad-json') {
          return { spec, kind: 'bad-json', body: { features: [...before, feature(p, raw, other, goodCount), ...after] } };
        }
        if (mode === 'too-many-groups-flag') {
          return { spec, kind: 'too-many-groups', body: { features: [...before, ...after], exceededTransferLimit: true } };
        }
        const many = Array.from({ length: 1001 }, (_, i) => feature(p, `V${i}`, other, 1));
        return { spec, kind: 'too-many-groups', body: { features: many } };
      });

    await fc.assert(
      fc.asyncProperty(bad, async ({ spec, kind, body }) => {
        const fake = createFakeFetch(() => ({ json: body }));
        let value: unknown;
        let error: unknown;
        try {
          value = await census(spec, { fetch: fake.fetch });
        } catch (e) {
          error = e;
        }
        expect(value).toBeUndefined();
        expect(error).toBeInstanceOf(CensusError);
        expect((error as CensusError).kind).toBe(kind);
        expect((error as CensusError).message).toBe(kind);
        expect(fake.calls()).toBe(1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('reads a null raw value as null inside the key', async () => {
    const fake = createFakeFetch(() => ({
      json: { features: [{ attributes: { [utilityRaise.field]: null, [homeRaise.field]: 'PB', n: 3 } }] },
    }));
    const result = await census(sideSpec, { fetch: fake.fetch });
    expect(result.rawCounts).toEqual({ '[null,"PB"]': 3 });
    expect(result.counts.lead).toBe(3);
  });
  it('rejects a raw value of -0 with bad-json, because its key would read as 0', async () => {
    const body = '{"features":[{"attributes":{"' + utilityRaise.field + '":-0,"' + homeRaise.field + '":"PB","n":3}}]}';
    const fake = createFakeFetch(() => ({ body }));
    await expect(census(sideSpec, { fetch: fake.fetch })).rejects.toMatchObject({ kind: 'bad-json' });
  });
});

describe('census side only, Socrata group counts', () => {
  const nys = specFor('nys');
  const nysUtility = nys?.utilitySide?.raiseOnly?.[0];
  const nysHome = nys?.homeSide?.raiseOnly?.[0];
  if (!nys || !nysUtility || !nysHome) throw new Error('the NYS spec must declare both side fields');

  const socrataSideSpec: SourceSpec = {
    key: nys.key,
    name: nys.name,
    order: nys.order,
    testBuilding: nys.testBuilding,
    fieldsHash: nys.fieldsHash,
    publisherPage: nys.publisherPage,
    dialect: nys.dialect,
    endpoint: nys.endpoint,
    locality: nys.locality,
    addressField: nys.addressField,
    addressPattern: nys.addressPattern,
    zipField: nys.zipField,
    asOf: nys.asOf,
    utilitySide: { official: { field: nysUtility.field, classMap: nysUtility.classMap } },
    homeSide: { official: { field: nysHome.field, classMap: nysHome.classMap } },
  };

  // Socrata sends counts as text and leaves a blank value out of the row.
  const rows = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      [nysUtility.field]: `V${i}`,
      [nysHome.field]: 'Lead',
      n: '1',
    }));

  it('accepts 1,150 groups', async () => {
    const fake = createFakeFetch(() => ({ json: rows(1150) }));
    const result = await census(socrataSideSpec, { fetch: fake.fetch });
    expect(result.total).toBe(1150);
    expect(result.counts.lead).toBe(1150);
    expect(fake.calls()).toBe(1);
  });

  it('accepts exactly 5,000 groups', async () => {
    const fake = createFakeFetch(() => ({ json: rows(5000) }));
    const result = await census(socrataSideSpec, { fetch: fake.fetch });
    expect(result.total).toBe(5000);
  });

  it('refuses 5,001 groups with too-many-groups and no counts', async () => {
    const fake = createFakeFetch(() => ({ json: rows(5001) }));
    let value: unknown;
    let error: unknown;
    try {
      value = await census(socrataSideSpec, { fetch: fake.fetch });
    } catch (e) {
      error = e;
    }
    expect(value).toBeUndefined();
    expect(error).toBeInstanceOf(CensusError);
    expect((error as CensusError).kind).toBe('too-many-groups');
    expect(fake.calls()).toBe(1);
  });

  it('reads a missing group key as null and classifies the line as unknown', async () => {
    const fake = createFakeFetch(() => ({ json: [{ [nysHome.field]: 'Copper', n: '4' }] }));
    const result = await census(socrataSideSpec, { fetch: fake.fetch });
    expect(result.rawCounts).toEqual({ '[null,"Copper"]': 4 });
    expect(result.counts.unknown).toBe(4);
    expect(result.counts['non-lead']).toBe(0);
    expect(result.total).toBe(4);
  });
});

describe('census side only, examples', () => {
  const wholeLine = detroitSpec.wholeLine;
  if (!wholeLine) throw new Error('the Detroit spec must declare a whole-line class');

  const statistics = JSON.stringify([
    { statisticType: 'count', onStatisticField: 'OBJECTID', outStatisticFieldName: 'n' },
  ]);

  it('sends one grouped query over both side fields and nothing else', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [] } }));
    await census(sideSpec, { fetch: fake.fetch });
    expect(fake.calls()).toBe(1);
    const url = new URL(fake.urls[0]!);
    expect(`${url.origin}${url.pathname}`).toBe(`${sideSpec.endpoint}/query`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      f: 'json',
      where: '1=1',
      returnGeometry: 'false',
      groupByFieldsForStatistics: `${utilityRaise.field},${homeRaise.field}`,
      outStatistics: statistics,
    });
  });

  it('sends one grouped query over the whole-line field on the whole-line path', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [] } }));
    const result = await census(detroitSpec, { fetch: fake.fetch });
    expect(fake.calls()).toBe(1);
    expect(result.basis).toBe('city class');
    expect(Object.fromEntries(new URL(fake.urls[0]!).searchParams)).toEqual({
      f: 'json',
      where: '1=1',
      returnGeometry: 'false',
      groupByFieldsForStatistics: wholeLine.field,
      outStatistics: statistics,
    });
  });

  it('labels the side-only result and keys rawCounts by the pair of raw values', async () => {
    const features = [
      { attributes: { [utilityRaise.field]: 'PB', [homeRaise.field]: null, n: 2 } },
      { attributes: { [utilityRaise.field]: null, [homeRaise.field]: 'PB', n: 3 } },
      { attributes: { [utilityRaise.field]: 'PB', [homeRaise.field]: 'PB', n: 4 } },
    ];
    const fake = createFakeFetch(() => ({ json: { features } }));
    const result = await census(sideSpec, { fetch: fake.fetch });
    expect(result.basis).toBe('combined sides');
    expect(Object.keys(result.rawCounts).sort()).toEqual(['["PB","PB"]', '["PB",null]', '[null,"PB"]']);
    expect(result.rawCounts).toEqual({ '["PB",null]': 2, '[null,"PB"]': 3, '["PB","PB"]': 4 });
    expect(fake.calls()).toBe(1);
  });

  for (const [name, spec, field] of [
    ['side-only', sideSpec, utilityRaise.field],
    ['whole-line', detroitSpec, wholeLine.field],
  ] as const) {
    const refuses = async (body: unknown) => {
      const fake = createFakeFetch(() => ({ json: body }));
      let value: unknown;
      let error: unknown;
      try {
        value = await census(spec, { fetch: fake.fetch });
      } catch (e) {
        error = e;
      }
      expect(value).toBeUndefined();
      expect(error).toBeInstanceOf(CensusError);
      expect((error as CensusError).kind).toBe('too-many-groups');
      expect(fake.calls()).toBe(1);
    };

    it(`${name}: exceededTransferLimit true gives too-many-groups and no counts`, async () => {
      await refuses({ features: [{ attributes: { [field]: 'PB', n: 1 } }], exceededTransferLimit: true });
    });

    it(`${name}: more than 1000 groups gives too-many-groups and no counts`, async () => {
      const features = Array.from({ length: 1001 }, (_, i) => ({ attributes: { [field]: `V${i}`, n: 1 } }));
      await refuses({ features });
    });

    it(`${name}: exactly 1000 groups is accepted`, async () => {
      const features = Array.from({ length: 1000 }, (_, i) => ({
        attributes: { [utilityRaise.field]: `V${i}`, [homeRaise.field]: null, [wholeLine.field]: `V${i}`, n: 1 },
      }));
      const fake = createFakeFetch(() => ({ json: { features } }));
      const result = await census(spec, { fetch: fake.fetch });
      expect(result.total).toBe(1000);
    });
  }
});

describe('census side only, CKAN group counts', () => {
  const pittsburgh = specFor('pittsburgh');
  const utility = pittsburgh?.utilitySide?.official;
  const home = pittsburgh?.homeSide?.official;
  if (!pittsburgh || !utility || !home) throw new Error('the Pittsburgh spec must declare both side fields');

  // CKAN sends counts as JSON numbers and wraps rows in result.records.
  const reply = (records: Record<string, unknown>[]) => ({ json: { success: true, result: { records } } });
  const records = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ [utility.field]: `V${i}`, [home.field]: 'LEAD', n: 1 }));

  it('accepts exactly 5,000 groups', async () => {
    const fake = createFakeFetch(() => reply(records(5000)));
    const result = await census(pittsburgh, { fetch: fake.fetch });
    expect(result.basis).toBe('combined sides');
    expect(result.total).toBe(5000);
    expect(result.counts.lead).toBe(5000);
    expect(fake.calls()).toBe(1);
  });

  it('refuses 5,001 groups with too-many-groups and no counts', async () => {
    const fake = createFakeFetch(() => reply(records(5001)));
    let value: unknown;
    let error: unknown;
    try {
      value = await census(pittsburgh, { fetch: fake.fetch });
    } catch (e) {
      error = e;
    }
    expect(value).toBeUndefined();
    expect(error).toBeInstanceOf(CensusError);
    expect((error as CensusError).kind).toBe('too-many-groups');
    expect(fake.calls()).toBe(1);
  });

  it('reads a missing group key as null and classifies the line as unknown', async () => {
    const fake = createFakeFetch(() => reply([{ [home.field]: 'NOT LEAD', n: 4 }]));
    const result = await census(pittsburgh, { fetch: fake.fetch });
    expect(result.rawCounts).toEqual({ '[null,"NOT LEAD"]': 4 });
    expect(result.counts.unknown).toBe(4);
    expect(result.counts['non-lead']).toBe(0);
    expect(result.total).toBe(4);
  });
});
