// Does not cover the recorded statistics fixture or the script's count comparison.
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import fc from 'fast-check';
import { census, CensusError } from '../src/census.js';
import { classify } from '../src/classify.js';
import { detroitSpec } from '../src/specs.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// The package.json on disk is real and valid, so the only way to reach a bad version
// value is to replace what packageVersion returns. Unset, it reads the real file.
const versionOverride = vi.hoisted(() => ({ active: false, value: undefined as unknown }));
vi.mock('../src/version.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/version.js')>();
  return {
    ...original,
    packageVersion: () => {
      if (!versionOverride.active) return original.packageVersion();
      const v = versionOverride.value;
      if (typeof v !== 'string' || v.trim() === '') {
        throw new Error('the package version could not be read');
      }
      return v;
    },
  };
});

// A function, so the narrowed type also reaches feedWith below.
function detroitWholeLine(): NonNullable<typeof detroitSpec.wholeLine> {
  if (!detroitSpec.wholeLine) throw new Error('the Detroit spec must declare a whole-line class');
  return detroitSpec.wholeLine;
}
const wholeLine = detroitWholeLine();

const keys = Object.keys(wholeLine.classMap);
const CLASSES = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const packageJsonVersion = (
  JSON.parse(readFileSync(`${PACKAGE_FOLDER}/package.json`, 'utf8')) as { version: string }
).version;

const wsChar = fc.constantFrom(' ', '\t', '\r', '\n');
const padded = fc
  .tuple(fc.array(wsChar, { maxLength: 3 }), fc.constantFrom(...keys), fc.array(wsChar, { maxLength: 3 }))
  .map(([a, k, b]) => a.join('') + k + b.join(''));

const rawValue = fc.oneof(
  fc.constantFrom(...keys),
  padded,
  fc.constantFrom('__proto__', 'constructor', '', ' ', 'Err:508', '#REF!'),
  fc.string({ maxLength: 12 }),
  fc.constant(null),
);

const groups = fc.array(fc.record({ value: rawValue, n: fc.nat() }), { maxLength: 20 });

function feedWith(list: { value: string | null; n: number }[]) {
  const features = list.map(({ value, n }) => ({
    attributes: { [wholeLine.field]: value, n },
  }));
  return createFakeFetch(() => ({ json: { features } }));
}

describe('census whole-line only', () => {
  it('Property 18: Whole-line census counts add up', async () => {
    // Feature: source-shapes, Property 18: Whole-line census counts add up
    // **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.7, 8.8, 8.9, 12.10**
    await fc.assert(
      fc.asyncProperty(groups, async (list) => {
        const fake = feedWith(list);
        const result = await census(detroitSpec, { fetch: fake.fetch });

        expect(Object.keys(result).sort()).toEqual(
          ['basis', 'counts', 'rawCounts', 'source', 'takenAt', 'total', 'version'],
        );

        const perClass: Record<string, number> = {
          lead: 0,
          'galvanized-requiring-replacement': 0,
          unknown: 0,
          'non-lead': 0,
        };
        let sum = 0;
        for (const { value, n } of list) {
          perClass[classify(value, wholeLine.classMap)] += n;
          sum += n;
        }
        expect(result.counts).toEqual(perClass);
        expect(Object.values(result.counts).reduce((a, b) => a + b, 0)).toBe(result.total);
        expect(result.total).toBe(sum);
        expect(Object.values(result.rawCounts).reduce((a, b) => a + b, 0)).toBe(result.total);
        expect(result.basis).toBe('city class');
        expect(result.version).toBe(packageJsonVersion);
        for (const { value } of list) {
          expect(Object.hasOwn(result.rawCounts, value === null ? '' : value)).toBe(true);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('census arithmetic', () => {
  it('Property 14: census arithmetic and classification are consistent', async () => {
    // Feature: core-slice, Property 14: Census arithmetic and classification are consistent
    // **Validates: Requirements 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.10, 17.2, 17.3**
    await fc.assert(
      fc.asyncProperty(groups, fc.date({ min: new Date(0), max: new Date('2100-01-01'), noInvalidDate: true }), async (list, when) => {
        const fake = feedWith(list);
        const result = await census(detroitSpec, { fetch: fake.fetch, now: () => when });

        expect(Object.keys(result).sort()).toEqual(
          ['basis', 'counts', 'rawCounts', 'source', 'takenAt', 'total', 'version'],
        );

        const expected = new Map<string, number>();
        for (const { value, n } of list) {
          const key = value === null ? '' : value;
          expected.set(key, (expected.get(key) ?? 0) + n);
        }

        const rawKeys = Object.keys(result.rawCounts);
        expect(rawKeys.length).toBe(expected.size);
        for (const [key, n] of expected) {
          expect(Object.hasOwn(result.rawCounts, key)).toBe(true);
          expect(result.rawCounts[key]).toBe(n);
        }

        const sumRaw = [...expected.values()].reduce((a, b) => a + b, 0);
        expect(result.total).toBe(sumRaw);
        if (list.length === 0) expect(result.total).toBe(0);

        expect(Object.keys(result.counts).sort()).toEqual([...CLASSES].sort());
        const perClass: Record<string, number> = {
          lead: 0,
          'galvanized-requiring-replacement': 0,
          unknown: 0,
          'non-lead': 0,
        };
        for (const [key, n] of expected) perClass[classify(key, wholeLine.classMap)] += n;
        expect(result.counts).toEqual(perClass);
        expect(Object.values(result.counts).reduce((a, b) => a + b, 0)).toBe(result.total);

        expect(result.source).toBe(detroitSpec.key);
        expect(result.version).toBe(packageJsonVersion);
        expect(result.takenAt).toMatch(ISO_UTC);
        expect(result.takenAt).toBe(when.toISOString());
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 14: census version equals the package.json version', async () => {
    const fake = feedWith([]);
    const result = await census(detroitSpec, { fetch: fake.fetch });
    expect(packageJsonVersion).toBe('0.11.0');
    expect(result.version).toBe(packageJsonVersion);
    expect(result.total).toBe(0);
  });
});

const goodGroup = fc.record({ value: rawValue, n: fc.nat() });
const badCount = fc.oneof(
  fc.integer({ min: -1_000_000, max: -1 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }).filter((x) => !Number.isInteger(x)),
  fc.string(),
  fc.constantFrom(null, true, {}, [], 'NaN', '5'),
);

// A group whose count is bad. The second form leaves `n` out of the attributes altogether.
const badGroup = fc.oneof(
  fc.record({ value: rawValue, n: badCount }).map(({ value, n }) => ({
    attributes: { [wholeLine.field]: value, n },
  })),
  rawValue.map((value) => ({ attributes: { [wholeLine.field]: value } })),
);

const goodFeature = goodGroup.map(({ value, n }) => ({
  attributes: { [wholeLine.field]: value, n },
}));

const badCountReply = fc
  .tuple(fc.array(goodFeature, { maxLength: 5 }), badGroup, fc.array(goodFeature, { maxLength: 5 }))
  .map(([before, bad, after]) => ({ features: [...before, bad, ...after] }));

async function outcomeOf(promise: Promise<unknown>): Promise<{ value?: unknown; error?: unknown }> {
  try {
    return { value: await promise };
  } catch (error) {
    return { error };
  }
}

describe('bad census replies', () => {
  it('Property 15: a bad count gives bad-count and no census', async () => {
    // Feature: core-slice, Property 15: A bad census response yields a named error and no census
    // **Validates: Requirements 12.9, 17.4**
    await fc.assert(
      fc.asyncProperty(badCountReply, async (reply) => {
        const fake = createFakeFetch(() => ({ json: reply }));
        const out = await outcomeOf(census(detroitSpec, { fetch: fake.fetch }));
        expect(out.value).toBeUndefined();
        expect(out.error).toBeInstanceOf(CensusError);
        expect((out.error as CensusError).kind).toBe('bad-count');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 15: an error object, bad JSON or a transport limit gives a named error', async () => {
    // Feature: core-slice, Property 15: A bad census response yields a named error and no census
    // **Validates: Requirements 12.9, 17.4**
    const cases = fc.oneof(
      fc
        .record({ code: fc.integer({ min: 1, max: 999 }), message: fc.string({ maxLength: 20 }) })
        .map((error) => ({ scripted: { json: { error } }, kind: 'feed-error' })),
      fc.constantFrom('malformed-json', 'empty-body').map((fault) => ({
        scripted: { fault: fault as 'malformed-json' | 'empty-body' },
        kind: 'bad-json',
      })),
      fc
        .constantFrom('server-error', 'oversize-body', 'transport-error', 'certificate-error', 'throw')
        .map((fault) => ({
          scripted: { fault: fault as 'server-error' | 'oversize-body' | 'transport-error' | 'certificate-error' | 'throw' },
          kind: 'transport-limit',
        })),
    );
    await fc.assert(
      fc.asyncProperty(cases, async ({ scripted, kind }) => {
        const fake = createFakeFetch(() => scripted);
        const out = await outcomeOf(census(detroitSpec, { fetch: fake.fetch }));
        expect(out.value).toBeUndefined();
        expect(out.error).toBeInstanceOf(CensusError);
        expect((out.error as CensusError).kind).toBe(kind);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 15: a missing, empty or non-string version gives no-version before any call', async () => {
    // Feature: core-slice, Property 15: A bad census response yields a named error and no census
    // **Validates: Requirements 12.9, 17.4**
    const badVersion = fc.oneof(
      fc.constantFrom(undefined, null, '', ' ', '\t\n'),
      fc.array(wsChar, { maxLength: 6 }).map((w) => w.join('')),
      fc.integer(),
      fc.boolean(),
      fc.array(fc.string(), { maxLength: 2 }),
      fc.constant({}),
    );
    versionOverride.active = true;
    try {
      await fc.assert(
        fc.asyncProperty(badVersion, async (version) => {
          versionOverride.value = version;
          const fake = createFakeFetch(() => ({ json: { features: [] } }));
          const out = await outcomeOf(census(detroitSpec, { fetch: fake.fetch }));
          expect(out.value).toBeUndefined();
          expect(out.error).toBeInstanceOf(CensusError);
          expect((out.error as CensusError).kind).toBe('no-version');
          expect(fake.calls()).toBe(0);
        }),
        { numRuns: RUNS_HEAVY },
      );
    } finally {
      versionOverride.active = false;
    }
  });
});
