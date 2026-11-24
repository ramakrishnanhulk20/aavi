// Covers the totals and group lines of summarizeGroups with the real classifier.
// It does not cover bad replies, escaping of raw values or the exit code of main.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { summarizeGroups, type Summary } from '../scripts/crosscheck.js';
import { classifyRecord, SEVERITY_ORDER } from '../src/classify.js';
import { detroitSpec, specs } from '../src/specs.js';
import { declaredParts } from '../src/parts.js';
import { groupCap } from '../src/feed.js';
import type { SourceSpec } from '../src/types.js';
import { sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const keysOf = (map: Record<string, unknown>): string[] => Object.keys(map);

// Mostly listed keys so every class shows up, with unlisted text (any characters) and nulls.
const valueFor = (map: Record<string, unknown>): fc.Arbitrary<string | null> =>
  fc.oneof(
    ...(keysOf(map).length > 0 ? [{ weight: 6, arbitrary: fc.constantFrom(...keysOf(map)) }] : []),
    { weight: 2, arbitrary: fc.string({ unit: 'binary', maxLength: 12 }) },
    { weight: 1, arbitrary: fc.constant(null) },
  );

const groupsFor = (spec: SourceSpec) =>
  fc.array(
    fc.record({
      values: fc
        .tuple(...declaredParts(spec).map((d) => valueFor(d.part.classMap)))
        .map((vals) => Object.fromEntries(declaredParts(spec).map((d, i) => [d.part.field, vals[i]]))),
      n: fc.integer({ min: 0, max: 1_000_000 }),
    }),
    { minLength: 0, maxLength: 40 },
  );

const specAndGroups = (hasWhole: boolean) =>
  sourceSpec
    .filter((spec) => (spec.wholeLine !== undefined) === hasWhole)
    .chain((spec) => groupsFor(spec).map((list) => ({ spec, list })));

function asSummary(result: Summary | string): Summary {
  if (typeof result === 'string') throw new Error(`expected a summary, got ${result}`);
  return result;
}

describe('crosscheck totals and group lines', () => {
  // Feature: source-shapes, Property 21: Crosscheck totals add up and the rule is never milder
  /**
   * **Validates: Requirements 10.3, 10.4, 10.5, 10.9**
   */
  it('adds up the three row totals and finds no less-severe row when a whole-line class is declared', () => {
    fc.assert(
      fc.property(specAndGroups(true), ({ spec, list }) => {
        const summary = asSummary(summarizeGroups(list, spec));
        const sum = list.reduce((acc, g) => acc + g.n, 0);
        expect(summary.hasWholeLine).toBe(true);
        expect(summary.total).toBe(sum);
        expect(summary.more + summary.equal + summary.less).toBe(summary.total);
        expect(summary.less).toBe(0);
        expect(summary.lines).toHaveLength(list.length);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  // Feature: source-shapes, Property 21: Crosscheck totals add up and the rule is never milder
  /**
   * **Validates: Requirements 10.3, 10.4, 10.5, 10.9**
   */
  it('adds up the per-class totals and prints only printable ASCII when no whole-line class is declared', () => {
    fc.assert(
      fc.property(specAndGroups(false), ({ spec, list }) => {
        const summary = asSummary(summarizeGroups(list, spec));
        const sum = list.reduce((acc, g) => acc + g.n, 0);
        expect(summary.hasWholeLine).toBe(false);
        expect(summary.total).toBe(sum);
        expect(SEVERITY_ORDER.reduce((acc, c) => acc + summary.byClass[c], 0)).toBe(summary.total);
        expect(summary.lines).toHaveLength(list.length);
        const width = declaredParts(spec).length + 3;
        summary.lines.forEach((line, i) => {
          expect(line).toMatch(/^[\t\u0020-\u007e]*$/);
          const fields = line.split('\t');
          const expected = classifyRecord(list[i]?.values, spec);
          expect(fields[0]).toBe('group');
          expect(fields[fields.length - 2]).toBe(expected.overall);
          expect(fields[fields.length - 1]).toBe(String(list[i]?.n));
          expect(fields.length).toBeGreaterThanOrEqual(width);
        });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: ckan-pittsburgh, Property 13: The group cap decides complete or truncated
  /**
   * **Validates: Requirements 9.4, 9.5, 9.6, 19.12**
   */
  it('gives too-many-groups exactly above the cap of the spec, for arcgis, socrata and ckan', () => {
    const all = [...specs.values()];
    const expectedCap = { arcgis: 1000, socrata: 5000, ckan: 5000 } as const;
    for (const dialect of ['arcgis', 'socrata', 'ckan'] as const) {
      expect(all.some((spec) => spec.dialect === dialect)).toBe(true);
    }
    // Any count from 0 to the cap plus 2, with extra weight on the edge where an off-by-one would show.
    const countFor = (cap: number): fc.Arbitrary<number> =>
      fc.oneof(
        { weight: 1, arbitrary: fc.integer({ min: 0, max: cap + 2 }) },
        { weight: 2, arbitrary: fc.integer({ min: cap - 3, max: cap + 2 }) },
      );
    fc.assert(
      fc.property(
        fc.constantFrom(...all).chain((spec) => countFor(groupCap(spec)).map((count) => ({ spec, count }))),
        ({ spec, count }) => {
          const cap = groupCap(spec);
          expect(cap).toBe(expectedCap[spec.dialect]);
          const values = Object.fromEntries(declaredParts(spec).map((d) => [d.part.field, null]));
          const list = Array.from({ length: count }, () => ({ values, n: 1 }));
          const result = summarizeGroups(list, spec);
          if (count > cap) expect(result).toBe('too-many-groups');
          else expect(typeof result).toBe('object');
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 60_000);

  it('gives totals of 0 and no group lines for an empty list', () => {
    const summary = asSummary(summarizeGroups([], detroitSpec));
    expect(summary).toMatchObject({ lines: [], total: 0, more: 0, equal: 0, less: 0 });
  });
});
// The bad-reply property below does not cover the escaping of good values or the privacy of good output.
import { afterEach, vi } from 'vitest';
import { main } from '../scripts/crosscheck.js';
import { TIMEOUT_MS } from '../src/net.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';

type FailureKind = 'feed-error' | 'bad-json' | 'transport-limit' | 'bad-count' | 'too-many-groups';
const FAILURE_KINDS: readonly FailureKind[] = [
  'feed-error',
  'bad-json',
  'transport-limit',
  'bad-count',
  'too-many-groups',
];

interface BadReply {
  sentinel: string;
  scripted: Scripted;
  kind: FailureKind;
}

const WHOLE_FIELD = (detroitSpec.wholeLine?.field ?? 'FEDERALCLASSIFICATION');
const UTILITY_FIELD = 'PUBLICMATERIAL';
const HOME_FIELD = 'PRIVATEMATERIAL';
const FIELD_NAMES = [WHOLE_FIELD, UTILITY_FIELD, HOME_FIELD];

type Attributes = Record<string, unknown>;

// The sentinel stands for any text from the reply. It must never reach the output.
const sentinelText = fc.nat().map((n) => `zq${n}zq`);

const goodText = (s: string): fc.Arbitrary<string | null> =>
  fc.oneof(fc.constant(null), fc.constant(s), fc.constantFrom('Lead', 'Non-Lead', 'Unknown'));

const goodGroup = (s: string): fc.Arbitrary<Attributes> =>
  fc
    .tuple(goodText(s), goodText(s), goodText(s), fc.integer({ min: 0, max: 1_000_000 }))
    .map(([w, u, h, n]) => ({ [WHOLE_FIELD]: w, [UTILITY_FIELD]: u, [HOME_FIELD]: h, n }));

const goodGroups = (s: string, max: number): fc.Arbitrary<Attributes[]> =>
  fc.array(goodGroup(s), { minLength: 0, maxLength: max });

const featuresOf = (groups: readonly unknown[], extra: Record<string, unknown> = {}): Scripted => ({
  json: { features: groups.map((attributes) => ({ attributes })), ...extra },
});

const reply = (sentinel: string, kind: FailureKind, scripted: Scripted): BadReply => ({ sentinel, kind, scripted });

const transportFault = (s: string): fc.Arbitrary<BadReply> =>
  fc.oneof(
    fc
      .constantFrom<Scripted['fault']>(
        'timeout',
        'oversize-body',
        'transport-error',
        'certificate-error',
        'server-error',
      )
      .map((fault) => reply(s, 'transport-limit', { fault })),
    fc
      .constantFrom(301, 302, 307, 308)
      .map((status) => reply(s, 'transport-limit', { status, redirectTo: `https://other-${s}.example.org/query` })),
  );

const brokenBody = (s: string): fc.Arbitrary<BadReply> =>
  fc.constantFrom<Scripted['fault']>('malformed-json', 'empty-body').map((fault) => reply(s, 'bad-json', { fault }));

const errorObject = (s: string): fc.Arbitrary<BadReply> =>
  fc
    .oneof(
      fc.record({ code: fc.integer(), message: fc.constant(s), details: fc.constant([s]) }),
      fc.constant(s),
      fc.integer(),
      fc.constant(true),
    )
    .map((error) => reply(s, 'feed-error', { json: { error } }));

const wrongShape = (s: string): fc.Arbitrary<BadReply> =>
  fc
    .tuple(
      goodGroups(s, 3),
      fc.constantFrom<unknown>(
        null,
        [],
        [s],
        s,
        7,
        false,
        {},
        { features: s },
        { features: null },
        { features: { [s]: s } },
        { features: [s] },
        { features: [null] },
        { features: [{}] },
        { features: [{ attributes: s }] },
        { features: [{ attributes: null }] },
        { features: [{ attributes: [s] }] },
      ),
      fc.boolean(),
    )
    .map(([groups, shape, embed]) => {
      const embedded =
        embed && typeof shape === 'object' && shape !== null && 'features' in shape && Array.isArray(shape.features)
          ? { features: [...groups.map((attributes) => ({ attributes })), ...(shape.features as unknown[])] }
          : shape;
      return reply(s, 'bad-json', { json: embedded });
    });

const badCount = (s: string): fc.Arbitrary<unknown> =>
  fc.oneof(
    fc.integer({ min: -1_000_000, max: -1 }),
    fc.double({ noNaN: true, noDefaultInfinity: true, min: -1e6, max: 1e6 }).filter((x) => !Number.isInteger(x)),
    fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    fc.double({ noNaN: true, noDefaultInfinity: true, min: 2 ** 53, max: 1e300 }),
    fc.constantFrom('', '1', '0', '-1', 'NaN', '1.5', s),
    fc.constantFrom(true, false, null, undefined),
    fc.constantFrom<unknown>({ n: 1 }, [1], [s]),
  );

const badCountReply = (s: string): fc.Arbitrary<BadReply> =>
  fc
    .tuple(goodGroups(s, 4), goodGroup(s), badCount(s), goodGroups(s, 4))
    .map(([before, bad, n, after]) => reply(s, 'bad-count', featuresOf([...before, { ...bad, n }, ...after])));

const overflowReply = (s: string): fc.Arbitrary<BadReply> =>
  fc
    .tuple(goodGroup(s), fc.integer({ min: 1, max: 5 }))
    .map(([g, copies]) =>
      reply(s, 'bad-count', featuresOf(Array.from({ length: copies + 1 }, () => ({ ...g, n: Number.MAX_SAFE_INTEGER })))),
    );

const badValue = (s: string): fc.Arbitrary<unknown> =>
  fc.oneof(
    // A safe integer is a valid group value now. JSON text turns -0 into 0, so -0 is tested on parsed values only.
    fc.double({ noNaN: true, noDefaultInfinity: true }).filter((x) => !Number.isSafeInteger(x)),
    fc.boolean(),
    fc.constantFrom<unknown>({ a: s }, [s], [], {}, undefined, 2 ** 53),
  );

const badValueReply = (s: string): fc.Arbitrary<BadReply> =>
  fc
    .tuple(goodGroups(s, 4), goodGroup(s), fc.constantFrom(...FIELD_NAMES), badValue(s), goodGroups(s, 4))
    .map(([before, good, field, value, after]) =>
      reply(s, 'bad-json', featuresOf([...before, { ...good, [field]: value }, ...after])),
    );

const truncatedReply = (s: string): fc.Arbitrary<BadReply> =>
  goodGroups(s, 5).map((groups) => reply(s, 'too-many-groups', featuresOf(groups, { exceededTransferLimit: true })));

const tooManyReply = (s: string): fc.Arbitrary<BadReply> =>
  fc
    .tuple(goodGroup(s), fc.integer({ min: 1001, max: 1100 }))
    .map(([g, size]) => reply(s, 'too-many-groups', featuresOf(Array.from({ length: size }, () => g))));

const badReply: fc.Arbitrary<BadReply> = sentinelText.chain((s) =>
  fc.oneof(
    transportFault(s),
    brokenBody(s),
    errorObject(s),
    wrongShape(s),
    badCountReply(s),
    overflowReply(s),
    badValueReply(s),
    truncatedReply(s),
    tooManyReply(s),
  ),
);

async function runMain(scripted: Scripted) {
  const out: string[] = [];
  const err: string[] = [];
  const fake = createFakeFetch(() => scripted);
  let finished = false;
  const pending = main([], { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fake.fetch });
  void pending.then(() => {
    finished = true;
  });
  // Fake timers drive the 10 second limit, so a stalled reply ends without a real wait.
  while (!finished) await vi.advanceTimersByTimeAsync(TIMEOUT_MS / 10);
  return { code: await pending, out, err, calls: fake.calls() };
}

describe('crosscheck bad replies', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Property 17: A bad reply prints one failure line and nothing else
   * **Validates: Requirements 10.9, 10.10, 10.11**
   */
  it('prints one error line from the fixed set, no output, no reply value and a non-zero code', async () => {
    vi.useFakeTimers();
    await fc.assert(
      fc.asyncProperty(badReply, async ({ sentinel, scripted, kind }) => {
        const { code, out, err, calls } = await runMain(scripted);

        expect(calls).toBe(1);
        expect(err).toEqual([`error: ${kind}`]);
        expect(FAILURE_KINDS).toContain(kind);
        expect(out).toEqual([]);
        expect(err.join('\n')).not.toContain(sentinel);
        expect(code).not.toBe(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// The privacy property below does not cover failure output. Property 17 above does.
const ADDRESS_FIELD = (detroitSpec as { addressField?: string }).addressField;

// Mostly plain ASCII, with the characters that could reorder or split a terminal line.
const awkwardChar = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom('A', 'b', 'Lead', ' ', '-', '"', '\\', 'x') },
  {
    weight: 3,
    arbitrary: fc.constantFrom('\u202e', '\u2028', '\u2029', '\n', '\r', '\t', '\u0000', '\u001b', '\u007f', '\u200f'),
  },
  { weight: 2, arbitrary: fc.constantFrom('\u00e9', '\u0416', '\u4e2d', '\u03a9', '\u00df') },
  { weight: 1, arbitrary: fc.constantFrom('\u{1f4a7}', '\u{10348}') },
);

// A value never holds "http", so any "http" in the output would come from the code itself.
const awkwardValue: fc.Arbitrary<string> = fc
  .array(awkwardChar, { minLength: 0, maxLength: 10 })
  .map((parts) => parts.join(''))
  .filter((text) => !/http/i.test(text));

const awkwardOrNull = fc.oneof({ weight: 8, arbitrary: awkwardValue }, { weight: 1, arbitrary: fc.constant(null) });

const awkwardGroup = fc.record({
  [WHOLE_FIELD]: awkwardOrNull,
  [UTILITY_FIELD]: awkwardOrNull,
  [HOME_FIELD]: awkwardOrNull,
  n: fc.integer({ min: 0, max: 1_000_000 }),
});

const escapeOutsideAscii = (text: string): string =>
  text.replace(/[^\u0020-\u007e]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);

describe('crosscheck privacy', () => {
  /**
   * Property 18: Crosscheck output never holds an address or a URL
   * **Validates: Requirements 10.4, 10.8**
   */
  it('prints plain printable ASCII, no URL and no address field, with odd characters as \\uXXXX escapes', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(awkwardGroup, { minLength: 1, maxLength: 8 }), async (list) => {
        const out: string[] = [];
        const err: string[] = [];
        const fake = createFakeFetch(() => featuresOf(list));
        await main([], { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fake.fetch });

        expect(err).toEqual([]);
        expect(out.length).toBeGreaterThan(0);

        for (const line of out) {
          expect(line).toMatch(/^[\t\u0020-\u007e]*$/);
          expect(line.toLowerCase()).not.toContain('http');
          expect(line).not.toContain(detroitSpec.endpoint);
          if (ADDRESS_FIELD !== undefined) expect(line).not.toContain(ADDRESS_FIELD);
          if (line.startsWith('group\t')) {
            const fields = line.split('\t');
            expect(fields).toHaveLength(6);
            expect(SEVERITY_ORDER).toContain(fields[4]);
            expect(fields[5]).toMatch(/^\d+$/);
          } else {
            expect(line).toMatch(/^rows (total|more-severe|equal|less-severe) \d+$/);
          }
        }

        const text = out.join('\n');
        for (const g of list) {
          for (const field of [WHOLE_FIELD, UTILITY_FIELD, HOME_FIELD]) {
            const value = g[field];
            if (value === null) continue;
            const printed = escapeOutsideAscii(JSON.stringify(value));
            expect(text).toContain(printed);
            for (const ch of String(value)) {
              const code = ch.codePointAt(0) ?? 0;
              if (code <= 0x7e) continue;
              for (let i = 0; i < ch.length; i += 1) {
                const unit = ch.charCodeAt(i).toString(16).padStart(4, '0');
                expect(printed).toContain(`\\u${unit}`);
              }
              expect(text).not.toContain(ch);
            }
          }
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// The number properties below do not cover main or the exit code. Text values are covered above.
const stlouisSpec = specs.get('stlouis') as SourceSpec;
const stlouisFields = declaredParts(stlouisSpec).map((d) => d.part.field);

// Listed codes so every class shows up, plus any safe integer. Negative zero is left to the other property.
const integerFor = (map: Record<string, unknown>): fc.Arbitrary<number> =>
  fc.oneof(
    { weight: 6, arbitrary: fc.constantFrom(...Object.keys(map).map(Number)) },
    { weight: 2, arbitrary: fc.integer({ min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }) },
  );

const integerGroups = fc.array(
  fc.record({
    values: fc
      .tuple(...declaredParts(stlouisSpec).map((d) => integerFor(d.part.classMap)))
      .map((vals) => Object.fromEntries(stlouisFields.map((f, i) => [f, (vals[i] as number) + 0]))),
    n: fc.integer({ min: 0, max: 1_000_000 }),
  }),
  { minLength: 1, maxLength: 30 },
);

describe('crosscheck number values', () => {
  // Feature: arcgis-cities, Property 16: Safe-integer group values are accepted and classified by their decimal key
  /**
   * **Validates: Requirements 10.3, 10.4**
   */
  it('accepts safe integers, classifies them as their decimal text and counts them', () => {
    fc.assert(
      fc.property(integerGroups, (list) => {
        const summary = asSummary(summarizeGroups(list, stlouisSpec));
        expect(summary.total).toBe(list.reduce((acc, g) => acc + g.n, 0));
        expect(SEVERITY_ORDER.reduce((acc, c) => acc + summary.byClass[c], 0)).toBe(summary.total);
        expect(summary.lines).toHaveLength(list.length);
        summary.lines.forEach((line, i) => {
          const values = list[i]?.values as Record<string, number>;
          const asText = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)]));
          const fields = line.split('\t');
          expect(line).toMatch(/^[\t\u0020-\u007e]*$/);
          expect(fields.slice(1, 1 + stlouisFields.length)).toEqual(stlouisFields.map((f) => String(values[f])));
          expect(fields[fields.length - 2]).toBe(classifyRecord(asText, stlouisSpec).overall);
          expect(fields[fields.length - 1]).toBe(String(list[i]?.n));
        });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: arcgis-cities, Property 17: Any other number, a boolean, an object or an array in a group is bad-json
  /**
   * **Validates: Requirements 10.9, 10.10**
   */
  it('gives bad-json for 2.5, NaN, Infinity, -0, true, an object or an array in any group field', () => {
    const bad = fc.oneof(
      fc.double({ noNaN: true, noDefaultInfinity: true }).filter((x) => !Number.isInteger(x)),
      fc.constantFrom<unknown>(
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        -0,
        2.5,
        2 ** 53,
        true,
        false,
        {},
        { a: 1 },
        [],
        [1],
      ),
    );
    fc.assert(
      fc.property(integerGroups, fc.nat(), fc.constantFrom(...stlouisFields), bad, (list, at, field, value) => {
        const index = at % list.length;
        const mixed = list.map((g, i) => (i === index ? { ...g, values: { ...g.values, [field]: value } } : g));
        expect(summarizeGroups(mixed, stlouisSpec)).toBe('bad-json');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
